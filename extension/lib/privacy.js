const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?<![\w])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?![\w])/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const CARD = /\b(?:\d[ -]?){13,19}\b/g;

function luhn(digits) {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

/** Masks personal data before page text leaves the device. Returns the text and what was removed. */
export function redact(text) {
  const counts = { emails: 0, phones: 0, cards: 0, ids: 0 };
  let out = text.replace(CARD, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19 || !luhn(digits)) return m;
    counts.cards++;
    return "[card number]";
  });
  out = out.replace(SSN, () => (counts.ids++, "[id number]"));
  out = out.replace(EMAIL, () => (counts.emails++, "[email]"));
  out = out.replace(PHONE, (m) => {
    if (/^\d+$/.test(m) && m.length > 11) return m;
    counts.phones++;
    return "[phone]";
  });
  return { text: out, counts, total: counts.emails + counts.phones + counts.cards + counts.ids };
}

export function hostMatches(hostname, pattern) {
  const p = pattern.trim().toLowerCase().replace(/^\*\./, "");
  if (!p) return false;
  const h = hostname.toLowerCase();
  // A bare word such as "bank" matches any host label that contains it, so bankofamerica.com is covered.
  if (!p.includes(".")) return h.split(".").some((label) => label.includes(p));
  return h === p || h.endsWith(`.${p}`);
}

export function blockedHost(settings, url) {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return "";
  }
  return (settings.neverSendDomains ?? []).find((d) => host && hostMatches(host, d)) ?? "";
}

/**
 * Decides whether a request may go to the chosen provider.
 * Local providers are always allowed; cloud ones need explicit consent and respect private windows and the blocklist.
 */
export function checkSendAllowed(settings, provider, { incognito = false, url = "", includesPage = false } = {}) {
  if (provider.kind === "local") return { ok: true };
  if (!settings.cloudConsent) {
    return { ok: false, reason: "Cloud AI is off. Turn it on in Settings to send requests to your provider." };
  }
  if (incognito && !settings.allowCloudInPrivate) {
    return { ok: false, reason: "Cloud AI is blocked in private windows. Switch to a local model or change this in Settings." };
  }
  if (url) {
    const blocked = blockedHost(settings, url);
    if (blocked) {
      return { ok: false, reason: `Pages on ${blocked} are never sent to cloud AI. Use a local model for this site.` };
    }
  }
  return { ok: true };
}
