import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSortPrompt, parseGroups, heuristicGroups, findDuplicates, siteOf, applyGroups } from "../extension/lib/tabsort.js";

const tabs = [
  { id: 11, title: "Rust book", url: "https://doc.rust-lang.org/book/" },
  { id: 12, title: "Flights to Lisbon", url: "https://www.google.com/travel/flights?q=secret" },
  { id: 13, title: "Docs", url: "https://docs.google.com/document/d/1" },
  { id: 14, title: "Tokio tutorial", url: "https://tokio.rs/tokio/tutorial" },
  { id: 15, title: "Lisbon hotels", url: "https://www.booking.com/city/pt/lisbon.html" },
];

test("the sort prompt sends only titles and site names unless full URLs are allowed", () => {
  assert.match(buildSortPrompt(tabs)[0].content, /one line per tab/);
  const short = buildSortPrompt(tabs)[1].content;
  assert.match(short, /1\. Rust book — doc\.rust-lang\.org/);
  assert.doesNotMatch(short, /secret/);
  assert.match(buildSortPrompt(tabs, { sendUrls: true })[1].content, /q=secret/);
});

test("parseGroups reads one topic per line and merges similar topic names", () => {
  const reply = "Here you go:\n1: Rust\n2: Travel planning\n3: **Docs**\n4: Rust async\n5: Travel\n99: Nope\n1: Duplicate";
  assert.deepEqual(parseGroups(reply, tabs), [
    { name: "Rust", color: "blue", tabIds: [11, 14] },
    { name: "Travel", color: "purple", tabIds: [12, 15] },
  ]);
});

test("parseGroups merges topic names that differ only by a leading article", () => {
  const reply = "1: The Rust Programming Language\n2: Lisbon\n4: Rust\n5: Lisbon";
  assert.deepEqual(parseGroups(reply, tabs), [
    { name: "Rust", color: "blue", tabIds: [11, 14] },
    { name: "Lisbon", color: "purple", tabIds: [12, 15] },
  ]);
});

test("parseGroups shortens long shared topic names and accepts numbered lists", () => {
  const reply = "1. The Rust Programming Language\n2. Lisbon\n4. The Rust Programming Language\n5. Lisbon";
  assert.deepEqual(parseGroups(reply, tabs), [
    { name: "Rust", color: "blue", tabIds: [11, 14] },
    { name: "Lisbon", color: "purple", tabIds: [12, 15] },
  ]);
});

test("parseGroups also accepts JSON groups from larger models", () => {
  const reply = '```json\n{"groups":[{"name":"Rust","tabs":[1,4]},{"name":"Lisbon trip","tabs":[2,5]}]}\n```';
  assert.deepEqual(
    parseGroups(reply, tabs).map((g) => [g.name, g.tabIds]),
    [["Rust", [11, 14]], ["Lisbon trip", [12, 15]]],
  );
});

test("parseGroups rejects replies without usable groups", () => {
  assert.throws(() => parseGroups("I can't do that", tabs), /didn't return/);
  assert.throws(() => parseGroups("1: Rust\n2: Travel\n3: Docs", tabs), /didn't find/);
});

test("siteOf groups subdomains under their site", () => {
  assert.equal(siteOf("docs.google.com"), "google.com");
  assert.equal(siteOf("www.bbc.co.uk"), "bbc.co.uk");
  assert.equal(siteOf("tokio.rs"), "tokio.rs");
});

test("heuristicGroups groups tabs that share a site", () => {
  assert.deepEqual(heuristicGroups(tabs), [{ name: "Google", color: "blue", tabIds: [12, 13] }]);
});

test("findDuplicates ignores fragments and keeps the first copy", () => {
  const dupes = findDuplicates([
    { id: 1, url: "https://a.com/x" },
    { id: 2, url: "https://a.com/x#top" },
    { id: 3, url: "about:blank" },
    { id: 4, url: "about:blank" },
    { id: 5, url: "https://a.com/y" },
  ]);
  assert.deepEqual(dupes, [2]);
});

test("applyGroups uses native tab groups when available", async () => {
  const calls = [];
  const b = {
    tabs: { group: async (o) => (calls.push(["group", o]), 7) },
    tabGroups: { update: async (id, o) => calls.push(["update", id, o]) },
  };
  assert.equal(await applyGroups(b, 1, [{ name: "Rust", color: "orange", tabIds: [11, 14] }]), "groups");
  assert.deepEqual(calls, [
    ["group", { tabIds: [11, 14], createProperties: { windowId: 1 } }],
    ["update", 7, { title: "Rust", color: "orange", collapsed: false }],
  ]);
});

test("applyGroups falls back to ordering tabs after pinned ones", async () => {
  const moves = [];
  const b = {
    tabs: {
      query: async () => [{ id: 1 }],
      move: async (ids, o) => moves.push([ids, o.index]),
    },
  };
  assert.equal(await applyGroups(b, 1, [{ tabIds: [5, 6] }, { tabIds: [9] }]), "ordered");
  assert.deepEqual(moves, [[[5, 6], 1], [[9], 3]]);
});
