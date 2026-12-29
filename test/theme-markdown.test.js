import { test } from "node:test";
import assert from "node:assert/strict";
import { mix, rgba, normalizeColor, stopsFor, browserThemeColors, browserTheme, PALETTES } from "../extension/lib/theme.js";
import { renderMarkdown } from "../extension/lib/markdown.js";
import { DEFAULT_SETTINGS } from "../extension/lib/settings.js";

test("color helpers", () => {
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(rgba("#ff0000", 0.5), "rgba(255, 0, 0, 0.5)");
  assert.equal(normalizeColor("#abc"), "#aabbcc");
  assert.equal(normalizeColor("rgb(1, 2, 3)"), "#010203");
  assert.equal(normalizeColor("papayawhip"), null);
});

test("stopsFor uses the palette, custom colors and optionally the site color", () => {
  const t = DEFAULT_SETTINGS.theme;
  assert.deepEqual(stopsFor(t), PALETTES.aurora.stops);
  assert.deepEqual(stopsFor({ ...t, palette: "custom" }), t.custom);
  assert.equal(stopsFor({ ...t, adaptToSite: true }, "#ff0000")[0], "#ff0000");
  assert.equal(stopsFor({ ...t, adaptToSite: false }, "#ff0000")[0], PALETTES.aurora.stops[0]);
});

test("every palette produces a complete browser theme in both modes", () => {
  for (const { stops } of Object.values(PALETTES)) {
    for (const dark of [true, false]) {
      const colors = browserThemeColors(stops, { dark, glass: 0.5 });
      for (const key of ["frame", "toolbar", "tab_selected", "toolbar_field", "popup", "sidebar"]) {
        assert.ok(colors[key], key);
      }
    }
  }
  const theme = browserTheme(DEFAULT_SETTINGS.theme);
  assert.match(theme.images.additional_backgrounds[0], /^data:image\/svg\+xml;base64,/);
});

test("renderMarkdown escapes HTML and renders common syntax", () => {
  assert.equal(renderMarkdown("<img src=x onerror=alert(1)>"), "<p>&lt;img src=x onerror=alert(1)&gt;</p>");
  assert.equal(renderMarkdown("- **a**\n- `b`"), "<ul><li><strong>a</strong></li><li><code>b</code></li></ul>");
  assert.equal(renderMarkdown("```\n<x>\n```"), "<pre><code>&lt;x&gt;</code></pre>");
  assert.equal(
    renderMarkdown("[ok](https://a.com) [bad](javascript:alert(1))"),
    '<p><a href="https://a.com" target="_blank" rel="noopener noreferrer">ok</a> [bad](javascript:alert(1))</p>',
  );
});
