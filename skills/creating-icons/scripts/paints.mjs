#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (v) => "#" + v.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");
const lighten = (h, t) => toHex(rgb(h).map((v) => v + (255 - v) * t));
const darken = (h, f) => toHex(rgb(h).map((v) => v * f));

const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
function toOklch(h) {
  const [r, g, b] = rgb(h).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C: Math.hypot(a, bb), H: Math.atan2(bb, a) };
}
function fromOklch(L, C, H) {
  const a = C * Math.cos(H);
  const b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
function fit(L, C, H) {
  let c = C;
  let v = fromOklch(L, c, H);
  while (v.some((x) => x < -0.001 || x > 1.001) && c > 0.002) {
    c *= 0.94;
    v = fromOklch(L, c, H);
  }
  return toHex(v.map(gam));
}

export const luminance = (h) => {
  const [r, g, b] = rgb(h).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

export const PANEL = { light: "#ffffff", dark: "#18181b" };

const LIGHT_SHIFT = {
  g3a: [0.18, 0.7], g3b: [0.12, 0.85],
  g2a: [0.09, 0.95], g2b: [0.02, 1.0],
  g1a: [-0.08, 1.0], g1b: [-0.18, 0.95],
  ln1: [-0.4, 0.8], ln2: [-0.2, 0.95], ln3: [0.14, 0.6],
};

const DARK_LEVEL = {
  g3a: [0.75, 0.8], g3b: [0.65, 0.8],
  g2a: [0.88, 1.0], g2b: [0.77, 1.15],
  g1a: [0.65, 1.1], g1b: [0.54, 1.1],
  ln1: [0.3, 0.95], ln2: [0.82, 0.9], ln3: [0.76, 0.6],
};

export function paintsFor(hex) {
  const acc = toOklch(hex);
  const light = {};
  for (const [k, [dL, c]] of Object.entries(LIGHT_SHIFT)) light[k] = fit(Math.min(0.95, Math.max(0.15, acc.L + dL)), acc.C * c, acc.H);
  const dark = {};
  for (const [k, [L, c]] of Object.entries(DARK_LEVEL)) dark[k] = fit(L, acc.C * c, acc.H);
  const deep = rgb(darken(hex, 0.45)).join(" ");
  light.sh = `rgb(${rgb(hex).join(" ")} / .32)`;
  light.sa = `rgb(${deep} / .26)`;
  light.cs = `rgb(${deep} / .34)`;
  dark.sh = "rgb(0 0 0 / .55)";
  dark.sa = "rgb(0 0 0 / .6)";
  dark.cs = "rgb(0 0 0 / .42)";
  return { light, dark };
}

const FLAT_LEVEL = {
  light: { f3: [0.84, 0.55], f2: [0.66, 1.0], f1: [0.32, 0.8], bd: [0.58, 1.0] },
  dark: { f3: [0.55, 0.75], f2: [0.8, 0.95], f1: [0.36, 0.8], bd: [0.88, 0.8] },
};

export function flatPaintsFor(hex) {
  const acc = toOklch(hex);
  const out = {};
  for (const mode of ["light", "dark"]) {
    out[mode] = {};
    for (const [k, [L, c]] of Object.entries(FLAT_LEVEL[mode])) out[mode][k] = fit(L, Math.max(acc.C * c, 0.05), acc.H);
  }
  return out;
}

export function flatReport(hex) {
  const p = flatPaintsFor(hex);
  const rows = [];
  for (const mode of ["light", "dark"]) {
    const t = p[mode];
    const check = (label, a, b, min) => {
      const r = contrast(a, b);
      rows.push({ label: `${mode} ${label}`, ratio: r, min, ok: r >= min });
    };
    check("t1 marks on t2 body", t.f1, t.f2, 3);
    check("t2 body against t3 plate", t.f2, t.f3, 1.3);
    check("t2 body against panel", t.f2, PANEL[mode], mode === "dark" ? 5 : 1.8);
    check("t3 plate against panel", t.f3, PANEL[mode], mode === "dark" ? 1.8 : 1.15);
    check("t1 marks on t3 plate", t.f1, t.f3, mode === "dark" ? 1.3 : 2);
  }
  return { ...p, rows };
}

export function report(hex) {
  const { light, dark } = paintsFor(hex);
  const rows = [];
  const check = (label, a, b, min, mode) => {
    const r = contrast(a, b);
    rows.push({ label: `${mode} ${label}`, ratio: r, min, ok: r >= min });
  };
  for (const [mode, p] of [["light", light], ["dark", dark]]) {
    const dk = mode === "dark";
    check("marks (ln1) on body (g2 mid)", p.ln1, p.g2b, 3, mode);
    check("marks (ln1) on plate (g3 mid)", p.ln1, p.g3b, 3, mode);
    check("body (g2b) against plate (g3b)", p.g2b, p.g3b, 1.3, mode);
    check("body top (g2a) against plate top (g3a)", p.g2a, p.g3a, 1.2, mode);
    check("t1 body (g1 mid) against panel", p.g1b, PANEL[mode], 3, mode);
    check("body edge: g2 base against panel", p.g2b, PANEL[mode], dk ? 6 : 1.9, mode);
    check("body edge: g2 top against panel", p.g2a, PANEL[mode], dk ? 8 : 1.4, mode);
    check("plate (g3 mid) against panel", p.g3b, PANEL[mode], dk ? 3 : 1.3, mode);
    check("t2 line (ln2) against panel", p.ln2, PANEL[mode], 2.5, mode);
  }
  return { light, dark, rows };
}

if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const hex = process.argv[2];
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) {
    console.error("usage: node paints.mjs #RRGGBB [--json|--flat]");
    process.exit(1);
  }
  if (process.argv.includes("--flat")) {
    const f = flatReport(hex);
    console.log(`flat accent ${hex}\ntoken  light    dark`);
    for (const k of Object.keys(f.light)) console.log(`${k.padEnd(6)} ${f.light[k].padEnd(8)} ${f.dark[k]}`);
    for (const r of f.rows) console.log(`${r.ok ? "ok  " : "LOW "} ${r.ratio.toFixed(2).padStart(5)}  >= ${String(r.min).padEnd(4)} ${r.label}`);
    const bad = f.rows.filter((r) => !r.ok);
    console.log(bad.length ? `\n${bad.length} LOW: shift the accent lightness (55 to 65%)` : "\nall flat contrast targets met");
    process.exit(0);
  }
  const { light, dark, rows } = report(hex);
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ light, dark, rows }, null, 2));
    process.exit(0);
  }
  console.log(`accent ${hex}`);
  console.log("token  light    dark");
  for (const k of Object.keys(light)) console.log(`${k.padEnd(6)} ${light[k].padEnd(8)} ${dark[k]}`);
  console.log("(sh key shadow, sa ambient shadow, cs contact shadow under lifted pieces; no rim: edges come from these tones and shadows)");
  console.log("\ncontrast (WCAG ratio)  target");
  for (const r of rows) console.log(`${r.ok ? "ok  " : "LOW "} ${r.ratio.toFixed(2).padStart(5)}  >= ${String(r.min).padEnd(4)} ${r.label}`);
  const low = rows.filter((r) => !r.ok);
  console.log(low.length ? `\n${low.length} LOW: choose a different accent lightness (55 to 65%) or hue shift, not new maths` : "\nall contrast targets met");
}
