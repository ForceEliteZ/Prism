import { getSettings, saveProvider } from "./lib/settings.js";
import { resolveProvider, complete, isLocalUrl } from "./lib/providers.js";
import { checkSendAllowed, blockedHost } from "./lib/privacy.js";
import {
  buildSortPrompt,
  parseGroups,
  heuristicGroups,
  applyGroups,
  ungroupAll,
  findDuplicates,
} from "./lib/tabsort.js";
import { browserTheme } from "./lib/theme.js";
import { themeColorInPage, canReadPages } from "./lib/page.js";
import { signInOpenRouter } from "./lib/oauth.js";

async function organizeWindow(windowId, { useAI = true } = {}) {
  const settings = await getSettings();
  const tabs = (await browser.tabs.query({ windowId })).filter((t) => !t.pinned);
  if (tabs.length < 2) return { groups: [], message: "Open a few more tabs first." };

  let groups = null;
  let source = "site";
  let note = "";
  if (useAI) {
    try {
      const provider = resolveProvider(settings);
      const win = await browser.windows.get(windowId);
      const gate = checkSendAllowed(settings, provider, { incognito: win.incognito });
      if (!gate.ok) throw new Error(gate.reason);
      const visible = provider.kind === "cloud" ? tabs.filter((t) => !blockedHost(settings, t.url ?? "")) : tabs;
      if (visible.length < 2) throw new Error("Too few tabs can be sent to cloud AI.");
      const reply = await complete(provider, buildSortPrompt(visible, { sendUrls: settings.tabSortSendUrls }), {
        maxTokens: 800,
        temperature: 0.1,
      });
      groups = parseGroups(reply, visible);
      source = provider.label;
    } catch (err) {
      note = `${err.message} Grouped by site instead.`;
    }
  }
  if (!groups) groups = heuristicGroups(tabs);
  if (!groups.length) return { groups: [], source, note, message: "No tabs share a site yet, so there's nothing to group." };

  await ungroupAll(browser, windowId);
  const how = await applyGroups(browser, windowId, groups);
  return {
    groups: groups.map((g) => ({ name: g.name, color: g.color, count: g.tabIds.length })),
    source,
    note,
    how,
  };
}

async function closeDuplicates(windowId) {
  const tabs = await browser.tabs.query({ windowId });
  const dupes = findDuplicates(tabs);
  if (dupes.length) await browser.tabs.remove(dupes);
  return { closed: dupes.length };
}

async function siteColorFor(windowId) {
  try {
    if (!(await canReadPages())) return "";
    const [tab] = await browser.tabs.query({ windowId, active: true });
    if (!tab || !/^https?:/.test(tab.url ?? "")) return "";
    const [res] = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: themeColorInPage });
    return res?.result ?? "";
  } catch {
    return "";
  }
}

async function updateTheme(theme, windowId) {
  try {
    if (windowId === undefined) await browser.theme.update(theme);
    else await browser.theme.update(windowId, theme);
  } catch {
    const { images, properties, ...colorsOnly } = theme;
    if (windowId === undefined) await browser.theme.update(colorsOnly);
    else await browser.theme.update(windowId, colorsOnly);
  }
}

async function applyTheme() {
  const { theme } = await getSettings();
  if (!theme.applyToBrowser) {
    await browser.theme.reset();
    return;
  }
  if (!theme.adaptToSite) {
    await updateTheme(browserTheme(theme));
    return;
  }
  for (const win of await browser.windows.getAll({ windowTypes: ["normal"] })) {
    await updateTheme(browserTheme(theme, await siteColorFor(win.id)), win.id);
  }
}

async function adaptWindow(windowId) {
  const { theme } = await getSettings();
  if (!theme.applyToBrowser || !theme.adaptToSite) return;
  await updateTheme(browserTheme(theme, await siteColorFor(windowId)), windowId);
}

browser.runtime.onMessage.addListener((msg) => {
  switch (msg?.type) {
    case "organize":
      return organizeWindow(msg.windowId, { useAI: msg.useAI !== false });
    case "ungroup":
      return ungroupAll(browser, msg.windowId).then((count) => ({ count }));
    case "closeDuplicates":
      return closeDuplicates(msg.windowId);
    case "applyTheme":
      return applyTheme();
    case "signInOpenRouter":
      return signInOpenRouter().then(async (key) => {
        await saveProvider("openrouter", { apiKey: key });
        return { ok: true };
      });
    default:
      return undefined;
  }
});

browser.commands.onCommand.addListener(async (command) => {
  if (command !== "organize-tabs") return;
  const win = await browser.windows.getCurrent();
  await organizeWindow(win.id);
});

// Ollama rejects requests whose Origin is a browser extension unless OLLAMA_ORIGINS is configured.
// Dropping the Origin header on Prism's own requests to local servers makes local AI work without setup.
const OWN_ORIGIN = browser.runtime.getURL("");
browser.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    const fromPrism = (details.originUrl ?? details.documentUrl ?? "").startsWith(OWN_ORIGIN);
    if (!fromPrism || !isLocalUrl(details.url)) return {};
    return { requestHeaders: details.requestHeaders.filter((h) => h.name.toLowerCase() !== "origin") };
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["blocking", "requestHeaders"],
);

// Firefox for Android has no sidebar, tab groups or window themes; the assistant opens as the toolbar popup instead.
if (browser.sidebarAction) {
  browser.action.onClicked.addListener(() => browser.sidebarAction.toggle());
} else {
  browser.action.setPopup({ popup: "sidebar/sidebar.html" });
}

browser.tabs.onActivated.addListener(({ windowId }) => adaptWindow(windowId));
browser.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === "complete" && tab.active) adaptWindow(tab.windowId);
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) {
    const before = JSON.stringify(changes.settings.oldValue?.theme);
    const after = JSON.stringify(changes.settings.newValue?.theme);
    if (before !== after) applyTheme();
  }
});

browser.runtime.onStartup.addListener(applyTheme);
browser.runtime.onInstalled.addListener(async ({ reason }) => {
  await applyTheme();
  if (reason === "install") browser.runtime.openOptionsPage();
});
