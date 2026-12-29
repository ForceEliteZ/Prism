export const PALETTES = {
  aurora: { name: "Aurora", stops: ["#7c3aed", "#06b6d4", "#22c55e"] },
  sunset: { name: "Sunset", stops: ["#f97316", "#ec4899", "#8b5cf6"] },
  ocean: { name: "Ocean", stops: ["#0ea5e9", "#2563eb", "#14b8a6"] },
  orchid: { name: "Orchid", stops: ["#c026d3", "#a855f7", "#f472b6"] },
  citrus: { name: "Citrus", stops: ["#facc15", "#84cc16", "#f97316"] },
  ember: { name: "Ember", stops: ["#ef4444", "#f59e0b", "#be123c"] },
  mint: { name: "Mint", stops: ["#10b981", "#6ee7b7", "#0891b2"] },
  lagoon: { name: "Lagoon", stops: ["#22d3ee", "#a78bfa", "#34d399"] },
  rose: { name: "Rose", stops: ["#fb7185", "#fda4af", "#e11d48"] },
  midnight: { name: "Midnight", stops: ["#4338ca", "#1e3a8a", "#7c3aed"] },
  sakura: { name: "Sakura", stops: ["#f9a8d4", "#c4b5fd", "#fbcfe8"] },
  graphite: { name: "Graphite", stops: ["#64748b", "#94a3b8", "#334155"] },
};

export function hexToRgb(hex) {
  let h = String(hex).trim().replace(/^#/, "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Invalid color ${hex}`);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

export function rgbToHex([r, g, b]) {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** Linear mix: amount 0 returns a, 1 returns b. */
export function mix(a, b, amount) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.map((v, i) => v + (cb[i] - v) * amount));
}

export function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`;
}

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function normalizeColor(value) {
  if (!value) return null;
  const v = String(value).trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return rgbToHex(hexToRgb(v));
  const m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  return m ? rgbToHex([m[1], m[2], m[3]].map(Number)) : null;
}

export function stopsFor(theme, siteColor) {
  const base = theme.palette === "custom" ? theme.custom : (PALETTES[theme.palette] ?? PALETTES.aurora).stops;
  const site = theme.adaptToSite ? normalizeColor(siteColor) : null;
  return site ? [site, base[1], base[2]] : base;
}

/** Firefox theme colors for a glassy, tinted window frame derived from three gradient stops. */
export function browserThemeColors(stops, { dark = true, glass = 0.55 } = {}) {
  const [a, b, c] = stops;
  const base = dark ? "#0b0b16" : "#f4f4fa";
  const text = dark ? "#f4f3ff" : "#17172b";
  const muted = dark ? "#c9c6e6" : "#45456a";
  const g = Math.max(0, Math.min(1, glass));
  const frame = mix(base, a, dark ? 0.42 : 0.3);
  return {
    frame,
    frame_inactive: mix(base, a, dark ? 0.25 : 0.18),
    tab_background_text: muted,
    tab_text: text,
    tab_selected: dark ? rgba("#ffffff", 0.1 + 0.08 * g) : rgba("#ffffff", 0.55 + 0.2 * (1 - g)),
    tab_line: b,
    tab_loading: c,
    toolbar: rgba(mix(base, b, dark ? 0.22 : 0.12), 1 - 0.55 * g),
    toolbar_text: text,
    toolbar_field: dark ? rgba("#ffffff", 0.07 + 0.05 * g) : rgba("#ffffff", 0.7),
    toolbar_field_text: text,
    toolbar_field_border: rgba(b, 0.35),
    toolbar_field_focus: dark ? rgba("#ffffff", 0.14) : "#ffffff",
    toolbar_field_border_focus: b,
    toolbar_top_separator: "transparent",
    toolbar_bottom_separator: rgba(b, 0.25),
    toolbar_vertical_separator: rgba(text, 0.12),
    button_background_hover: rgba(b, 0.22),
    button_background_active: rgba(b, 0.36),
    icons: text,
    icons_attention: c,
    popup: mix(base, a, dark ? 0.16 : 0.06),
    popup_text: text,
    popup_border: rgba(b, 0.35),
    popup_highlight: rgba(b, 0.45),
    popup_highlight_text: text,
    sidebar: mix(base, b, dark ? 0.14 : 0.06),
    sidebar_text: text,
    sidebar_border: rgba(b, 0.3),
    sidebar_highlight: rgba(b, 0.45),
    sidebar_highlight_text: text,
    ntp_background: mix(base, a, dark ? 0.2 : 0.1),
    ntp_text: text,
  };
}

export function gradientSvg(stops, dark) {
  const [a, b, c] = stops;
  const o = dark ? 0.55 : 0.4;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="140" preserveAspectRatio="none">` +
    `<defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="0">` +
    `<stop offset="0" stop-color="${a}" stop-opacity="${o}"/>` +
    `<stop offset="0.5" stop-color="${b}" stop-opacity="${o * 0.8}"/>` +
    `<stop offset="1" stop-color="${c}" stop-opacity="${o}"/>` +
    `</linearGradient></defs><rect width="2400" height="140" fill="url(#g)"/></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

export function browserTheme(themeSettings, siteColor) {
  const stops = stopsFor(themeSettings, siteColor);
  return {
    colors: browserThemeColors(stops, themeSettings),
    images: { additional_backgrounds: [gradientSvg(stops, themeSettings.dark)] },
    properties: { additional_backgrounds_alignment: ["top"], additional_backgrounds_tiling: ["no-repeat"] },
  };
}

/** CSS custom properties for the extension's own liquid-glass pages. */
export function cssVars(themeSettings) {
  const [a, b, c] = stopsFor(themeSettings);
  const dark = themeSettings.dark;
  const g = themeSettings.glass;
  return {
    "--c1": a,
    "--c2": b,
    "--c3": c,
    "--bg": dark ? "#08080f" : "#eef0f8",
    "--text": dark ? "#f4f3ff" : "#17172b",
    "--muted": dark ? "rgba(244,243,255,.62)" : "rgba(23,23,43,.6)",
    "--glass": dark ? `rgba(255,255,255,${(0.05 + 0.07 * g).toFixed(3)})` : `rgba(255,255,255,${(0.35 + 0.3 * g).toFixed(3)})`,
    "--glass-strong": dark ? `rgba(255,255,255,${(0.1 + 0.08 * g).toFixed(3)})` : `rgba(255,255,255,${(0.55 + 0.3 * g).toFixed(3)})`,
    "--edge": dark ? "rgba(255,255,255,.18)" : "rgba(255,255,255,.75)",
    "--blur": `${Math.round(10 + 26 * g)}px`,
    "--accent-text": luminance(b) > 0.45 ? "#14142a" : "#ffffff",
  };
}

export function applyCssVars(themeSettings, el = document.documentElement) {
  for (const [k, v] of Object.entries(cssVars(themeSettings))) el.style.setProperty(k, v);
  el.dataset.mode = themeSettings.dark ? "dark" : "light";
}
