// Marca própria (white-label): brand_color sobrescreve --brand, --brand-hover e --brand-subtle.
// Contraste mínimo de 4,5:1 contra branco; se falhar, usa a cor padrão (design/tokens.css).
export const DEFAULT_BRAND = "#0E7C66";
export const MIN_CONTRAST = 4.5;

type RGB = [number, number, number];

export function parseHex(hex: string): RGB | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const toHex = ([r, g, b]: RGB) => "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase();

export function luminance([r, g, b]: RGB): number {
  const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: RGB, b: RGB): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];

export interface BrandResult {
  ok: boolean; ratio: number | null; reason: string | null;
  vars: Record<string, string>; // vazio quando a cor não serve (cai na padrão)
}

/** Deriva hover (mais escura) e subtle (bem clara) a partir da cor; recusa a que não tem contraste. */
export function deriveBrand(hex: string | null | undefined): BrandResult {
  if (!hex) return { ok: false, ratio: null, reason: null, vars: {} };
  const rgb = parseHex(hex);
  if (!rgb) return { ok: false, ratio: null, reason: "Use uma cor no formato #RRGGBB.", vars: {} };
  const ratio = contrast(rgb, WHITE);
  if (ratio < MIN_CONTRAST) {
    return { ok: false, ratio, reason: `Contraste ${ratio.toFixed(1).replace(".", ",")}:1 contra branco; o mínimo é 4,5:1. Usaremos a cor padrão.`, vars: {} };
  }
  const hover = mix(rgb, BLACK, 0.18);
  const subtle = mix(rgb, WHITE, 0.92);
  const border = mix(rgb, WHITE, 0.6);
  return {
    ok: true, ratio, reason: null,
    vars: {
      "--brand": toHex(rgb), "--brand-hover": toHex(hover), "--brand-subtle": toHex(subtle),
      "--brand-subtle-fg": toHex(mix(rgb, BLACK, 0.35)), "--brand-border": toHex(border),
    },
  };
}

const DARK_SURFACE: RGB = [14, 29, 19]; // --surface do tema escuro (design/tokens.css)
const DARK_TEXT: RGB = [11, 26, 12];

/** CSS da marca própria para ``.brand-scope`` nos dois temas: no escuro a cor é clareada até ter contraste. */
export function brandCss(brand: BrandResult): string {
  if (!brand.ok) return "";
  const rgb = parseHex(brand.vars["--brand"])!;
  let t = 0;
  while (t < 1 && contrast(mix(rgb, WHITE, t), DARK_SURFACE) < MIN_CONTRAST + 2) t += 0.05;
  const base = mix(rgb, WHITE, t);
  const dark = {
    "--brand": toHex(base), "--brand-hover": toHex(mix(base, WHITE, 0.3)), "--brand-fg": toHex(DARK_TEXT),
    "--brand-subtle": toHex(mix(base, DARK_SURFACE, 0.82)), "--brand-subtle-fg": toHex(mix(base, WHITE, 0.4)),
    "--brand-border": toHex(mix(base, DARK_SURFACE, 0.55)),
  };
  const rule = (vars: Record<string, string>) => Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";");
  return `.brand-scope{${rule({ ...brand.vars, "--brand-fg": toHex(WHITE) })}}`
    + `[data-theme="dark"] .brand-scope,.brand-scope [data-theme="dark"]{${rule(dark)}}`;
}
