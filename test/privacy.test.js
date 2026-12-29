import { test } from "node:test";
import assert from "node:assert/strict";
import { redact, checkSendAllowed, hostMatches } from "../extension/lib/privacy.js";
import { withDefaults } from "../extension/lib/settings.js";

test("redact masks emails, phones, valid card numbers and SSNs", () => {
  const r = redact("Mail jane.doe@example.com or call (555) 123-4567. Card 4111 1111 1111 1111, SSN 123-45-6789.");
  assert.equal(r.text, "Mail [email] or call [phone]. Card [card number], SSN [id number].");
  assert.deepEqual(r.counts, { emails: 1, phones: 1, cards: 1, ids: 1 });
  assert.equal(r.total, 4);
});

test("redact leaves ordinary numbers alone", () => {
  const text = "In 2024 the population was 1234567890123 and order #12345 shipped.";
  assert.equal(redact(text).text, text);
});

test("hostMatches matches a domain and its subdomains", () => {
  assert.ok(hostMatches("mail.google.com", "mail.google.com"));
  assert.ok(hostMatches("online.chase.com", "*.chase.com"));
  assert.ok(!hostMatches("notchase.com", "chase.com"));
  assert.ok(hostMatches("www.bankofamerica.com", "bank"));
  assert.ok(!hostMatches("example.com", "bank"));
});

test("checkSendAllowed always allows local models", () => {
  const s = withDefaults({});
  assert.deepEqual(checkSendAllowed(s, { kind: "local" }, { incognito: true, url: "https://paypal.com", includesPage: true }), { ok: true });
});

test("checkSendAllowed requires consent, respects private windows and the site blocklist", () => {
  const cloud = { kind: "cloud" };
  assert.equal(checkSendAllowed(withDefaults({}), cloud).ok, false);

  const consented = withDefaults({ cloudConsent: true });
  assert.equal(checkSendAllowed(consented, cloud).ok, true);
  assert.match(checkSendAllowed(consented, cloud, { incognito: true }).reason, /private windows/);
  assert.match(
    checkSendAllowed(consented, cloud, { url: "https://www.paypal.com/myaccount", includesPage: true }).reason,
    /paypal\.com/,
  );
  assert.equal(checkSendAllowed(consented, cloud, { url: "https://www.paypal.com" }).ok, false);
  assert.equal(checkSendAllowed(consented, cloud, { url: "https://example.com" }).ok, true);
});
