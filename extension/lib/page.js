// Runs inside the web page via scripting.executeScript, so it must stay self-contained.
// innerText skips scripts, styles and form field values, so typed passwords and inputs are never read.
export function extractPageInPage(maxChars) {
  try {
    const textOf = (node) => (node?.innerText || node?.textContent || "").trim();
    const pick = () => {
      const preferred = document.querySelector("#mw-content-text, #content article, article .mw-parser-output");
      if (preferred && textOf(preferred).length > 400) return preferred;
      const candidates = [...document.querySelectorAll("article, main, [role=main]")];
      const best = candidates.sort((a, b) => textOf(b).length - textOf(a).length)[0];
      return best && textOf(best).length > 400 ? best : document.body || document.documentElement;
    };
    const root = pick();
    if (!root) return { readError: "This page has no readable content yet." };
    const clone = root.cloneNode(true);
    const chrome =
      "script, style, noscript, iframe, svg, textarea, select, input, [contenteditable], [hidden], [aria-hidden=true], [role=dialog], [aria-modal=true], #siteNotice, .frb, [class*='frb-'], [id*='fundraising'], [class*='fundraising'], [class*='donate'], [id*='donate'], [class*='cookie'], [id*='cookie'], [class*='consent'], [id*='consent']";
    for (const el of clone.querySelectorAll(chrome)) el.remove();
    // innerText is empty on a detached node, so park the cleaned copy off-screen while reading it.
    let text = "";
    if (document.body && clone.style) {
      clone.style.cssText = "position:fixed;left:-99999px;top:0;width:800px;";
      document.body.appendChild(clone);
      text = textOf(clone);
      clone.remove();
    } else {
      text = textOf(clone);
    }
    if (!text) text = textOf(document.body) || textOf(document.documentElement);
    text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    const meta = document.querySelector('meta[name="theme-color"]');
    return {
      title: document.title,
      url: location.href,
      selection: String(getSelection() ?? "").trim().slice(0, 4000),
      text: text.slice(0, maxChars),
      truncated: text.length > maxChars,
      themeColor: meta?.getAttribute("content") ?? "",
    };
  } catch (error) {
    return { readError: error?.message || "Couldn't read this page." };
  }
}

export function themeColorInPage() {
  return document.querySelector('meta[name="theme-color"]')?.getAttribute("content") ?? "";
}

export const ALL_SITES = { origins: ["<all_urls>"] };

export async function canReadPages() {
  return browser.permissions.contains(ALL_SITES);
}

export async function readTab(tab, maxChars) {
  if (!/^https?:|^file:/.test(tab.url ?? "")) {
    throw new Error("This page can't be read (browser pages and the add-on store are off limits).");
  }
  const [res] = await browser.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractPageInPage,
    args: [maxChars],
  });
  if (res?.error) throw new Error(res.error.message || String(res.error));
  if (!res?.result) throw new Error("Couldn't read this page.");
  if (res.result.readError) throw new Error(res.result.readError);
  return res.result;
}
