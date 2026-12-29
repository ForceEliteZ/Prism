#!/usr/bin/env node
// One command to set up and launch Prism: deps, Firefox, local AI, then the browser.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir, platform, arch } from "node:os";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PROFILE = join(ROOT, ".profile");
const CACHE = join(ROOT, ".firefox");
const MODEL = process.env.PRISM_MODEL || "llama3.2:3b";
const OLLAMA = "http://127.0.0.1:11434";
const MIN_FIREFOX = 139;
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const passthrough = args.filter((a) => !a.startsWith("--"));

const SETUP_ONLY = flags.has("--setup");
const SKIP_OLLAMA = flags.has("--no-ollama");
const KEEP_OLLAMA = flags.has("--keep-ollama");
const HELP = flags.has("--help") || flags.has("-h");

let ollamaChild = null;
let startedOllama = false;
let stoppingOllama = false;
let browserChild = null;

function log(msg) {
  console.log(`Prism  ${msg}`);
}

function fail(msg, code = 1) {
  console.error(`Prism  ${msg}`);
  process.exit(code);
}

function run(cmd, cmdArgs, opts = {}) {
  const result = spawnSync(cmd, cmdArgs, {
    stdio: "inherit",
    cwd: ROOT,
    env: process.env,
    ...opts,
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function which(bin) {
  const finder = platform() === "win32" ? "where" : "which";
  const result = spawnSync(finder, [bin], { encoding: "utf8" });
  if (result.status !== 0) return "";
  return result.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean) || "";
}

function isExec(path) {
  try {
    return existsSync(path) && statSync(path).isFile();
  } catch {
    return false;
  }
}

function firefoxVersion(bin) {
  const result = spawnSync(bin, ["--version"], { encoding: "utf8" });
  const text = `${result.stdout || ""} ${result.stderr || ""}`;
  const match = text.match(/(\d+)\./);
  return match ? Number(match[1]) : 0;
}

function firefoxCandidates() {
  const home = homedir();
  if (platform() === "darwin") {
    return [
      process.env.FIREFOX,
      "/Applications/Firefox.app/Contents/MacOS/firefox",
      "/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox",
      "/Applications/Firefox Nightly.app/Contents/MacOS/firefox",
      join(home, "Applications/Firefox.app/Contents/MacOS/firefox"),
      which("firefox"),
    ];
  }
  if (platform() === "win32") {
    const pf = process.env.ProgramFiles || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const local = process.env.LOCALAPPDATA || join(home, "AppData", "Local");
    return [
      process.env.FIREFOX,
      join(pf, "Mozilla Firefox", "firefox.exe"),
      join(pf86, "Mozilla Firefox", "firefox.exe"),
      join(local, "Mozilla Firefox", "firefox.exe"),
      which("firefox"),
    ];
  }
  return [
    process.env.FIREFOX,
    which("firefox"),
    which("firefox-esr"),
    "/usr/bin/firefox",
    "/usr/local/bin/firefox",
    join(home, ".local/bin/firefox"),
    join(CACHE, "firefox", "firefox"),
    "/opt/firefox/firefox",
  ];
}

function macAppBundle(firefoxBin) {
  const marker = ".app/";
  const idx = firefoxBin.indexOf(marker);
  if (idx === -1) return "";
  return firefoxBin.slice(0, idx + 4);
}

function clearMacQuarantine() {
  if (platform() !== "darwin") return;
  spawnSync("xattr", ["-dr", "com.apple.quarantine", ROOT], { stdio: "ignore" });
}

function findFirefox() {
  for (const candidate of firefoxCandidates()) {
    if (!candidate || !isExec(candidate)) continue;
    const version = firefoxVersion(candidate);
    if (version && version < MIN_FIREFOX) {
      log(`Skipping ${candidate} (Firefox ${version}; Prism needs ${MIN_FIREFOX}+).`);
      continue;
    }
    return candidate;
  }
  return "";
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  mkdirSync(dirname(dest), { recursive: true });
  await pipeline(res.body, createWriteStream(dest));
}

function extractTar(archive, dest) {
  mkdirSync(dest, { recursive: true });
  const status = run("tar", ["-xf", archive, "-C", dest]);
  if (status !== 0) fail("Could not extract Firefox.");
}

async function installFirefox() {
  if (platform() === "darwin") {
    if (which("brew")) {
      log("Firefox not found. Installing it with Homebrew…");
      if (run("brew", ["install", "--cask", "firefox"]) === 0) return findFirefox();
    }
    fail("Firefox not found. Install Firefox 139+ from https://www.mozilla.org/firefox/ and run ./prism again.");
  }

  if (platform() === "win32") {
    fail("Firefox not found. Install Firefox 139+ from https://www.mozilla.org/firefox/ and run prism.cmd again.");
  }

  log("Firefox not found. Downloading the current Firefox build…");
  const os = arch() === "arm64" ? "linux64-aarch64" : "linux64";
  const url = `https://download.mozilla.org/?product=firefox-latest-ssl&os=${os}&lang=en-US`;
  const archive = join(CACHE, "firefox.tar.xz");
  mkdirSync(CACHE, { recursive: true });
  await download(url, archive);
  rmSync(join(CACHE, "firefox"), { recursive: true, force: true });
  extractTar(archive, CACHE);
  const bin = join(CACHE, "firefox", "firefox");
  if (!isExec(bin)) fail("Firefox downloaded, but the binary was not found.");
  chmodSync(bin, 0o755);
  log(`Firefox is ready at ${bin}`);
  return bin;
}

function ensureNodeModules() {
  const webExt = join(ROOT, "node_modules", ".bin", platform() === "win32" ? "web-ext.cmd" : "web-ext");
  if (existsSync(webExt)) return;
  log("Installing Prism dependencies…");
  const npm = platform() === "win32" ? "npm.cmd" : "npm";
  if (run(npm, ["install"]) !== 0) fail("npm install failed. Install Node.js 18+ and try again.");
}

async function ollamaUp() {
  try {
    const res = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForOllama(ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await ollamaUp()) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function startOllama() {
  log("Starting Ollama for this Prism session…");
  ollamaChild = spawn("ollama", ["serve"], {
    detached: platform() !== "win32",
    stdio: "ignore",
    cwd: ROOT,
  });
  startedOllama = true;
  ollamaChild.unref();
}

function stopOllama() {
  if (!startedOllama || stoppingOllama || KEEP_OLLAMA) return;
  stoppingOllama = true;
  log("Stopping Ollama…");
  const pid = ollamaChild?.pid;
  try {
    if (pid) {
      if (platform() === "win32") {
        spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        try {
          process.kill(-pid, "SIGTERM");
        } catch {
          try {
            process.kill(pid, "SIGTERM");
          } catch {
            // The process may already have exited.
          }
        }
      }
    }
  } finally {
    startedOllama = false;
    ollamaChild = null;
    stoppingOllama = false;
  }
}

function shutdown(code = 0) {
  if (browserChild && !browserChild.killed) {
    try {
      browserChild.kill("SIGTERM");
    } catch {
      // Firefox may already be closed.
    }
  }
  stopOllama();
  process.exit(code);
}

async function modelPresent() {
  try {
    const res = await fetch(`${OLLAMA}/api/tags`);
    if (!res.ok) return false;
    const data = await res.json();
    const names = (data.models || []).map((m) => m.name);
    return names.some((name) => name === MODEL || name.startsWith(`${MODEL}-`) || name === `${MODEL}:latest`);
  } catch {
    return false;
  }
}

async function ensureOllama() {
  if (SKIP_OLLAMA) {
    log("Skipping local AI setup (--no-ollama).");
    return;
  }

  let bin = which("ollama");
  if (!bin) {
    if (platform() === "linux" || platform() === "darwin") {
      if (platform() === "linux" && !which("zstd")) {
        log("Installing zstd, which Ollama needs…");
        if (which("apt-get")) {
          if (run("sudo", ["-n", "apt-get", "install", "-y", "zstd"]) !== 0) {
            run("sudo", ["-n", "apt-get", "update"]);
            run("sudo", ["-n", "apt-get", "install", "-y", "zstd"]);
          }
        } else if (which("dnf")) run("sudo", ["-n", "dnf", "install", "-y", "zstd"]);
      }
      log("Ollama not found. Installing the local AI engine…");
      const installer = spawnSync("bash", ["-lc", "curl -fsSL https://ollama.com/install.sh | sh"], {
        stdio: "inherit",
        cwd: ROOT,
      });
      if (installer.status === 0) bin = which("ollama");
    }
  }

  if (!bin) {
    log("Ollama is not installed. Prism will still open; install it from https://ollama.com for on-device AI.");
    return;
  }

  if (!(await ollamaUp())) {
    startOllama();
    if (!(await waitForOllama())) {
      log("Ollama did not start. Prism will still open; start Ollama yourself for on-device AI.");
      stopOllama();
      return;
    }
  } else {
    log("Ollama is already running. Prism will use it and leave it running after you quit.");
  }

  if (await modelPresent()) {
    log(`Local model ${MODEL} is ready.`);
    return;
  }

  log(`Downloading local model ${MODEL} (first run only)…`);
  if (run("ollama", ["pull", MODEL]) !== 0) {
    log(`Could not download ${MODEL}. Prism will still open.`);
  }
}

function allowsUnsignedProfileAddons(firefoxBin) {
  return /Developer Edition|Nightly/i.test(firefoxBin);
}

function installAddonIntoProfile() {
  const extensionsDir = join(PROFILE, "extensions");
  const target = join(extensionsDir, "prism@prism-browser.app");
  mkdirSync(extensionsDir, { recursive: true });
  rmSync(target, { recursive: true, force: true });
  cpSync(join(ROOT, "extension"), target, { recursive: true });
  // Firefox rebuilds this list on startup. A stale copy can hide a freshly copied add-on.
  rmSync(join(PROFILE, "extensions.json"), { force: true });
  rmSync(join(PROFILE, "addonStartup.json.lz4"), { force: true });
}

function prepareProfile(firefoxBin) {
  mkdirSync(join(PROFILE, "chrome"), { recursive: true });
  const userJs = readFileSync(join(ROOT, "browser/profile/user.js"), "utf8");
  // These prefs let Prism load into its own profile. The launcher never reads
  // the user's default Firefox profiles.ini, which macOS can deny with EPERM.
  const launchPrefs = `
// Prism launcher: load the add-on in this profile only.
user_pref("devtools.debugger.remote-enabled", true);
user_pref("devtools.debugger.prompt-connection", false);
user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.enabledScopes", 15);
`;
  writeFileSync(join(PROFILE, "user.js"), `${userJs}\n${launchPrefs}`);
  cpSync(join(ROOT, "browser/profile/chrome/userChrome.css"), join(PROFILE, "chrome", "userChrome.css"));
  if (allowsUnsignedProfileAddons(firefoxBin)) installAddonIntoProfile();
}

function findFreeTcpPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

async function installPrismAddon(port) {
  const remoteModule = pathToFileURL(join(ROOT, "node_modules", "web-ext", "lib", "firefox", "remote.js")).href;
  const { connectWithMaxRetries } = await import(remoteModule);
  const remote = await connectWithMaxRetries({ port });
  await remote.installTemporaryAddon(join(ROOT, "extension"), false);
}

async function waitForPort(port, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const reachable = await new Promise((resolve) => {
      const client = connect({ host: "127.0.0.1", port }, () => {
        client.end();
        resolve(true);
      });
      client.on("error", () => resolve(false));
    });
    if (reachable) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

async function launch(firefox) {
  prepareProfile(firefox);
  const profileInstall = allowsUnsignedProfileAddons(firefox);
  const port = profileInstall ? 0 : await findFreeTcpPort();
  log("Opening Firefox with Prism…");
  const firefoxArgs = profileInstall
    ? ["-no-remote", "-profile", PROFILE, ...passthrough, "about:blank"]
    : ["-no-remote", "-profile", PROFILE, "-start-debugger-server", String(port), ...passthrough, "about:blank"];
  if (platform() === "darwin") {
    // Launch through macOS so Firefox helper processes are not sandboxed by the parent app.
    const app = macAppBundle(firefox);
    if (!app) fail(`Could not find the Firefox app bundle for ${firefox}`);
    browserChild = spawn("open", ["-n", "-W", "-a", app, "--args", ...firefoxArgs], {
      stdio: "inherit",
      cwd: ROOT,
    });
  } else {
    browserChild = spawn(firefox, ["-foreground", ...firefoxArgs], {
      stdio: "inherit",
      cwd: ROOT,
    });
  }
  browserChild.on("exit", (code) => {
    stopOllama();
    process.exit(code ?? 0);
  });
  if (profileInstall) {
    log("Prism is loaded. Close Firefox to quit.");
    return;
  }
  try {
    if (!(await waitForPort(port))) {
      throw new Error(`Firefox debugger did not start on port ${port}`);
    }
    await installPrismAddon(port);
    log("Prism is loaded. Close Firefox to quit.");
  } catch (error) {
    if (browserChild && !browserChild.killed) {
      try {
        browserChild.kill("SIGTERM");
      } catch {
        // Firefox may already have exited.
      }
    }
    fail(`Firefox opened, but Prism could not be loaded: ${error?.message || error}`);
  }
}

function printHelp() {
  console.log(`Prism — one command to set up and run

Usage:
  ./prism               Set up anything missing, then open Firefox with Prism
  ./prism --setup       Install dependencies and local AI, but do not open Firefox
  ./prism --no-ollama   Skip Ollama and open Prism anyway
  ./prism --keep-ollama Leave Ollama running after Prism closes
  ./prism --help        Show this help

Ollama starts with Prism and stops when you close Firefox, unless it was already running.

Windows: prism.cmd
`);
}

async function main() {
  if (HELP) {
    printHelp();
    return;
  }

  const major = Number(process.versions.node.split(".")[0]);
  if (major < 18) fail("Node.js 18 or later is required. Install it from https://nodejs.org and run ./prism again.");

  clearMacQuarantine();
  ensureNodeModules();

  let firefox = findFirefox();
  if (!firefox) firefox = await installFirefox();
  if (!firefox) fail("Firefox 139 or later is required.");
  log(`Using Firefox: ${firefox}`);

  process.on("SIGINT", () => shutdown(130));
  process.on("SIGTERM", () => shutdown(143));
  process.on("exit", () => stopOllama());

  await ensureOllama();

  if (SETUP_ONLY) {
    stopOllama();
    log("Setup finished. Run ./prism to open Firefox.");
    return;
  }

  await launch(firefox);
}

main().catch((err) => fail(err?.message || String(err)));
