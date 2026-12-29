import { getSettings, saveSettings, saveProvider } from "../lib/settings.js";
import { PROVIDERS, resolveProvider, listModels, complete } from "../lib/providers.js";
import { PALETTES, applyCssVars, rgbToHex } from "../lib/theme.js";
import { ALL_SITES } from "../lib/page.js";

const $ = (id) => document.getElementById(id);
let s;
let savedTimer;

function flashSaved() {
  $("saved").hidden = false;
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => ($("saved").hidden = true), 1200);
}

async function save(patch) {
  if ("mode" in patch || "localProvider" in patch || "cloudProvider" in patch) $("test-result").textContent = "";
  s = await saveSettings(patch);
  applyCssVars(s.theme);
  flashSaved();
  render();
}

async function saveProv(id, patch) {
  await saveProvider(id, patch);
  s = await getSettings();
  flashSaved();
  render();
}

function providerFor(id) {
  const kind = PROVIDERS[id].kind === "cloud" ? "cloud" : "local";
  return resolveProvider({ ...s, mode: kind, [kind === "cloud" ? "cloudProvider" : "localProvider"]: id });
}

function setValue(el, value) {
  if (document.activeElement !== el) el.value = value ?? "";
}

function render() {
  document.querySelector(`input[name=mode][value=${s.mode}]`).checked = true;
  $("local-section").hidden = s.mode !== "local";
  $("cloud-section").hidden = s.mode !== "cloud";

  const lp = providerFor(s.localProvider);
  $("local-provider").value = s.localProvider;
  setValue($("local-url"), lp.baseUrl);
  setValue($("local-model"), lp.model);
  setValue($("local-key"), lp.apiKey);
  $("local-key-row").hidden = s.localProvider !== "custom";
  $("local-help").textContent =
    PROVIDERS[s.localProvider].help + (lp.kind === "cloud" ? " This address isn't on your device or network, so it's treated as cloud AI." : "");

  const cp = providerFor(s.cloudProvider);
  const oauth = PROVIDERS[s.cloudProvider].auth === "oauth";
  $("cloud-provider").value = s.cloudProvider;
  $("oauth-row").hidden = !oauth;
  $("key-row").hidden = oauth;
  setValue($("cloud-key"), cp.apiKey);
  setValue($("cloud-model"), cp.model);
  $("signin").hidden = oauth && !!cp.apiKey;
  $("signout").hidden = !(oauth && cp.apiKey);
  $("signin-status").textContent = oauth && cp.apiKey ? "Signed in to OpenRouter" : "";
  $("cloud-help").textContent = PROVIDERS[s.cloudProvider].help;
  $("cloud-consent").checked = s.cloudConsent;
  const active = resolveProvider(s);
  $("consent-row").hidden = active.kind !== "cloud";

  $("redact").checked = s.redactForCloud;
  $("private-cloud").checked = s.allowCloudInPrivate;
  $("sort-urls").checked = s.tabSortSendUrls;
  setValue($("never"), s.neverSendDomains.join("\n"));
  setValue($("max-chars"), s.maxPageChars);

  for (const tile of $("palettes").children) tile.classList.toggle("selected", tile.dataset.id === s.theme.palette);
  s.theme.custom.forEach((c, i) => setValue($(`cust-${i}`), c));
  setValue($("glass"), s.theme.glass);
  document.querySelector(`input[name=dark][value="${s.theme.dark ? 1 : 0}"]`).checked = true;
  $("apply-browser").checked = s.theme.applyToBrowser;
  $("adapt-site").checked = s.theme.adaptToSite;
}

function buildPalettes() {
  const entries = [...Object.entries(PALETTES), ["custom", { name: "Custom", stops: null }]];
  for (const [id, p] of entries) {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "swatch";
    tile.dataset.id = id;
    tile.textContent = p.name;
    const stops = () => p.stops ?? s.theme.custom;
    tile.style.background = `linear-gradient(135deg, ${stops().join(", ")})`;
    tile.onclick = () => save({ theme: { palette: id } });
    $("palettes").append(tile);
  }
}

function refreshCustomTile() {
  const tile = $("palettes").querySelector('[data-id="custom"]');
  tile.style.background = `linear-gradient(135deg, ${s.theme.custom.join(", ")})`;
}

function hslHex(h, sat, l) {
  const a = sat * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return rgbToHex([f(0), f(8), f(4)]);
}

async function findModels(id, listEl, inputEl) {
  const status = $("test-result");
  status.className = "small";
  status.textContent = "Looking for models…";
  try {
    const provider = providerFor(id);
    if (provider.kind === "cloud" && !s.cloudConsent) throw new Error("Turn on “Send my requests to this provider” first.");
    const models = await listModels(provider);
    $(listEl).replaceChildren();
    for (const m of models) $(listEl).append(new Option(m, m));
    status.textContent = models.length ? `Found ${models.length} models. Click the model box to pick one.` : "No models found.";
    if (models.length && !$(inputEl).value) await saveProv(id, { model: models[0] });
    $(inputEl).focus();
  } catch (err) {
    status.className = "small bad";
    status.textContent = err.message;
  }
}

function bind() {
  for (const r of document.querySelectorAll("input[name=mode]")) r.onchange = () => save({ mode: r.value });

  $("local-provider").onchange = (e) => save({ localProvider: e.target.value });
  $("local-url").onchange = async (e) => {
    const baseUrl = e.target.value.trim();
    try {
      const origin = `${new URL(baseUrl).origin}/*`;
      if (!(await browser.permissions.contains({ origins: [origin] }))) {
        await browser.permissions.request({ origins: [origin] });
      }
    } catch {}
    await saveProv(s.localProvider, { baseUrl });
  };
  $("local-model").onchange = (e) => saveProv(s.localProvider, { model: e.target.value.trim() });
  $("local-key").onchange = (e) => saveProv(s.localProvider, { apiKey: e.target.value.trim() });
  $("local-find").onclick = () => findModels(s.localProvider, "local-models", "local-model");

  $("cloud-provider").onchange = (e) => save({ cloudProvider: e.target.value });
  $("cloud-key").onchange = (e) => saveProv(s.cloudProvider, { apiKey: e.target.value.trim() });
  $("cloud-model").onchange = (e) => saveProv(s.cloudProvider, { model: e.target.value.trim() });
  $("cloud-find").onclick = () => findModels(s.cloudProvider, "cloud-models", "cloud-model");
  $("cloud-consent").onchange = (e) => save({ cloudConsent: e.target.checked });
  $("signin").onclick = async () => {
    if (!s.cloudConsent) {
      $("signin-status").textContent = "Turn on “Send my requests to this provider” first.";
      return;
    }
    $("signin-status").textContent = "Opening OpenRouter…";
    try {
      await browser.runtime.sendMessage({ type: "signInOpenRouter" });
      s = await getSettings();
      render();
    } catch (err) {
      $("signin-status").textContent = err.message;
    }
  };
  $("signout").onclick = () => saveProv("openrouter", { apiKey: "" });

  $("test").onclick = async () => {
    const out = $("test-result");
    out.className = "small";
    out.textContent = "Testing…";
    try {
      const p = resolveProvider(s);
      if (p.kind === "cloud" && !s.cloudConsent) throw new Error("Turn on “Send my requests to this provider” first.");
      const reply = await complete(p, [{ role: "user", content: "Reply with just the word OK." }], { maxTokens: 20 });
      out.className = "small ok";
      out.textContent = `Connected to ${p.label} (${p.model}): “${reply.trim().slice(0, 40)}”`;
    } catch (err) {
      out.className = "small bad";
      out.textContent = err.message;
    }
  };

  $("redact").onchange = (e) => save({ redactForCloud: e.target.checked });
  $("private-cloud").onchange = (e) => save({ allowCloudInPrivate: e.target.checked });
  $("sort-urls").onchange = (e) => save({ tabSortSendUrls: e.target.checked });
  $("never").onchange = (e) =>
    save({ neverSendDomains: e.target.value.split("\n").map((d) => d.trim()).filter(Boolean) });
  $("max-chars").onchange = (e) => save({ maxPageChars: Math.max(1000, Number(e.target.value) || 12000) });

  for (let i = 0; i < 3; i++) {
    $(`cust-${i}`).oninput = async (e) => {
      const custom = [...s.theme.custom];
      custom[i] = e.target.value;
      await save({ theme: { custom, palette: "custom" } });
      refreshCustomTile();
    };
  }
  $("shuffle").onclick = async () => {
    const h = Math.random() * 360;
    const spread = 40 + Math.random() * 100;
    const custom = [hslHex(h, 0.85, 0.55), hslHex((h + spread) % 360, 0.8, 0.55), hslHex((h + spread * 2) % 360, 0.85, 0.6)];
    await save({ theme: { custom, palette: "custom" } });
    refreshCustomTile();
  };
  $("glass").oninput = (e) => save({ theme: { glass: Number(e.target.value) } });
  for (const r of document.querySelectorAll("input[name=dark]")) r.onchange = () => save({ theme: { dark: r.value === "1" } });
  $("apply-browser").onchange = (e) => save({ theme: { applyToBrowser: e.target.checked } });
  $("adapt-site").onchange = (e) => {
    const on = e.target.checked;
    // permissions.request must be called synchronously from the click.
    const granted = on ? browser.permissions.request(ALL_SITES) : Promise.resolve(true);
    granted.then((ok) => save({ theme: { adaptToSite: on && ok } }));
  };
}

async function init() {
  s = await getSettings();
  applyCssVars(s.theme);
  buildPalettes();
  bind();
  render();
}

init();
