import { describe, expect, it } from "vitest";
import { contrast, deriveBrand, DEFAULT_BRAND, luminance, parseHex, toHex } from "@/lib/brand";

const WHITE: [number, number, number] = [255, 255, 255];

describe("marca própria (white-label)", () => {
  it("calcula o contraste WCAG: preto/branco = 21:1 e iguais = 1:1", () => {
    expect(contrast([0, 0, 0], WHITE)).toBeCloseTo(21, 5);
    expect(contrast(WHITE, WHITE)).toBeCloseTo(1, 5);
    expect(luminance(WHITE)).toBeCloseTo(1, 5);
  });
  it("a cor padrão do sistema passa no mínimo de 4,5:1", () => {
    const rgb = parseHex(DEFAULT_BRAND)!;
    expect(contrast(rgb, WHITE)).toBeGreaterThanOrEqual(4.5);
  });
  it("aceita uma cor com contraste e deriva hover (mais escura) e subtle (bem clara)", () => {
    const b = deriveBrand("#1F4E79");
    expect(b.ok).toBe(true);
    expect(Object.keys(b.vars).sort()).toEqual(["--brand", "--brand-border", "--brand-hover", "--brand-subtle", "--brand-subtle-fg"]);
    expect(b.vars["--brand"]).toBe("#1F4E79");
    expect(luminance(parseHex(b.vars["--brand-hover"])!)).toBeLessThan(luminance(parseHex("#1F4E79")!));
    expect(luminance(parseHex(b.vars["--brand-subtle"])!)).toBeGreaterThan(0.85);
  });
  it("recusa cor clara demais e cai na cor padrão (sem variáveis)", () => {
    const b = deriveBrand("#F5E663");
    expect(b.ok).toBe(false);
    expect(b.vars).toEqual({});
    expect(b.ratio!).toBeLessThan(4.5);
    expect(b.reason).toMatch(/mínimo é 4,5:1.*cor padrão/);
  });
  it("trata cor vazia e formato inválido", () => {
    expect(deriveBrand(null)).toMatchObject({ ok: false, reason: null, vars: {} });
    expect(deriveBrand("verde").reason).toBe("Use uma cor no formato #RRGGBB.");
    expect(deriveBrand("#12345").ok).toBe(false);
  });
  it("converte hex de ida e volta", () => {
    expect(toHex(parseHex("#0e7c66")!)).toBe("#0E7C66");
  });
});
