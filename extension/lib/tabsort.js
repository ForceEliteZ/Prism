export const GROUP_COLORS = ["blue", "purple", "cyan", "green", "yellow", "orange", "red", "pink", "grey"];

export function hostOf(url) {
  try {
    const u = new URL(url);
    return u.protocol.startsWith("http") ? u.hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

/** Approximates the registrable domain, e.g. docs.google.com -> google.com, bbc.co.uk -> bbc.co.uk. */
export function siteOf(host) {
  const parts = host.split(".");
  if (parts.length <= 2) return host;
  const sld = parts[parts.length - 2];
  const short = ["co", "com", "org", "net", "gov", "ac", "edu"].includes(sld) && parts[parts.length - 1].length === 2;
  return parts.slice(short ? -3 : -2).join(".");
}

export function buildSortPrompt(tabs, { sendUrls = false } = {}) {
  const lines = tabs.map((t, i) => {
    const where = sendUrls ? t.url : hostOf(t.url) || "(browser page)";
    return `${i + 1}. ${t.title?.slice(0, 120) || "Untitled"} — ${where}`;
  });
  return [
    {
      role: "system",
      content:
        "You group browser tabs. Reply with one line per tab: NUMBER: TOPIC.\n" +
        "TOPIC is one or two words. Reuse the exact same TOPIC for related tabs.\n" +
        "Programming pages about one language share that language name, including libraries and tutorials.\n" +
        "Travel pages about one city share that city name.\n" +
        "Only output those lines.",
    },
    { role: "user", content: `Tabs:\n${lines.join("\n")}` },
  ];
}

const LINE = /^\s*(?:[-*]\s*)?(?:tab\s*)?#?(\d+)\s*[:.)\-–—]\s*(.+?)\s*$/i;

const STOP_WORDS = new Set(["the", "a", "an", "my", "your", "and", "of"]);

function cleanName(name) {
  return name.replace(/[*_`"]/g, "").replace(/[.,;:!]+$/, "").trim().slice(0, 40);
}

function displayName(names) {
  const shortest = names.reduce((a, b) => (b.length < a.length ? b : a));
  if (shortest.length <= 24) return shortest;
  const word = shortest.split(/\s+/).find((w) => !STOP_WORDS.has(w.toLowerCase()));
  return word ? word.replace(/^./, (c) => c.toUpperCase()) : shortest.slice(0, 24);
}

function assignmentsFromLines(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const m = line.match(LINE);
    if (m && cleanName(m[2])) out.push({ n: Number(m[1]), name: cleanName(m[2]) });
  }
  return out;
}

function assignmentsFromJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced ? fenced[1] : text;
  const start = src.indexOf("{");
  const end = src.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let data;
  try {
    data = JSON.parse(src.slice(start, end + 1));
  } catch {
    return [];
  }
  return (data.groups ?? []).flatMap((g) => (g.tabs ?? []).map((n) => ({ n: Number(n), name: cleanName(String(g.name || "Group")) })));
}

/**
 * Turns the model's answer into groups of real tab ids. Topic names that share a first word
 * ("Travel", "Travel planning") are merged, and single-tab topics stay ungrouped.
 */
export function parseGroups(text, tabs) {
  let assignments = assignmentsFromLines(text);
  if (!assignments.length) assignments = assignmentsFromJson(text);
  if (!assignments.length) throw new Error("The AI didn't return any groups.");

  const byKey = new Map();
  const used = new Set();
  for (const { n, name } of assignments) {
    const tab = tabs[n - 1];
    if (!tab || used.has(tab.id)) continue;
    used.add(tab.id);
    const key = name.toLowerCase().split(/\s+/).find((w) => !STOP_WORDS.has(w)) ?? name.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, { names: [], tabIds: [] });
    const entry = byKey.get(key);
    entry.names.push(name);
    entry.tabIds.push(tab.id);
  }
  const groups = [...byKey.values()]
    .filter((g) => g.tabIds.length >= 2)
    .map((g, i) => ({
      name: displayName(g.names),
      color: GROUP_COLORS[i % GROUP_COLORS.length],
      tabIds: g.tabIds,
    }));
  if (!groups.length) throw new Error("The AI didn't find tabs that belong together.");
  return groups;
}

/** Offline fallback: groups tabs that share a site. */
export function heuristicGroups(tabs) {
  const bySite = new Map();
  for (const t of tabs) {
    const host = hostOf(t.url);
    if (!host) continue;
    const site = siteOf(host);
    if (!bySite.has(site)) bySite.set(site, []);
    bySite.get(site).push(t.id);
  }
  return [...bySite.entries()]
    .filter(([, ids]) => ids.length >= 2)
    .map(([site, ids], i) => ({
      name: site.split(".")[0].replace(/^./, (c) => c.toUpperCase()),
      color: GROUP_COLORS[i % GROUP_COLORS.length],
      tabIds: ids,
    }));
}

export function findDuplicates(tabs) {
  const seen = new Map();
  const dupes = [];
  for (const t of tabs) {
    const key = t.url?.split("#")[0];
    if (!key || key.startsWith("about:")) continue;
    if (seen.has(key)) dupes.push(t.id);
    else seen.set(key, t.id);
  }
  return dupes;
}

export function supportsTabGroups(b) {
  return typeof b.tabs?.group === "function" && typeof b.tabGroups?.update === "function";
}

/** Applies groups as native Firefox tab groups, or keeps related tabs together where groups aren't available. */
export async function applyGroups(b, windowId, groups) {
  if (supportsTabGroups(b)) {
    for (const g of groups) {
      const groupId = await b.tabs.group({ tabIds: g.tabIds, createProperties: { windowId } });
      await b.tabGroups.update(groupId, { title: g.name, color: g.color, collapsed: false });
    }
    return "groups";
  }
  const pinned = (await b.tabs.query({ windowId, pinned: true })).length;
  let index = pinned;
  for (const g of groups) {
    await b.tabs.move(g.tabIds, { windowId, index });
    index += g.tabIds.length;
  }
  return "ordered";
}

export async function ungroupAll(b, windowId) {
  if (!supportsTabGroups(b)) return 0;
  const tabs = await b.tabs.query({ windowId });
  const grouped = tabs.filter((t) => t.groupId !== undefined && t.groupId !== -1).map((t) => t.id);
  if (grouped.length) await b.tabs.ungroup(grouped);
  return grouped.length;
}
