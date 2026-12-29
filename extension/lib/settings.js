export const DEFAULT_SETTINGS = {
  mode: "local",
  localProvider: "ollama",
  cloudProvider: "openrouter",
  providers: {},
  cloudConsent: false,
  redactForCloud: true,
  allowCloudInPrivate: false,
  neverSendDomains: [
    "bank",
    "paypal.com",
    "chase.com",
    "wellsfargo.com",
    "bankofamerica.com",
    "mail.google.com",
    "gmail.com",
    "outlook.live.com",
    "outlook.com",
    "outlook.office.com",
  ],
  tabSortSendUrls: false,
  maxPageChars: 12000,
  theme: {
    palette: "aurora",
    custom: ["#7c3aed", "#06b6d4", "#f472b6"],
    dark: true,
    glass: 0.55,
    applyToBrowser: true,
    adaptToSite: false,
  },
};

function merge(base, over) {
  if (!over || typeof over !== "object" || Array.isArray(over)) return over ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = base && typeof base[k] === "object" && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

export function withDefaults(stored) {
  return merge(DEFAULT_SETTINGS, stored ?? {});
}

// Kept in storage.local, never storage.sync, so keys and preferences don't leave the device.
export async function getSettings() {
  const { settings } = await browser.storage.local.get("settings");
  return withDefaults(settings);
}

export async function saveSettings(patch) {
  const next = merge(await getSettings(), patch);
  await browser.storage.local.set({ settings: next });
  return next;
}

export async function saveProvider(id, patch) {
  const s = await getSettings();
  const providers = { ...s.providers, [id]: { ...(s.providers[id] ?? {}), ...patch } };
  await browser.storage.local.set({ settings: { ...s, providers } });
}
