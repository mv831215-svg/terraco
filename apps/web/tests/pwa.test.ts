import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PWA_BACKGROUND, PWA_THEME } from "@/lib/pwa";

const tokens = fs.readFileSync(path.resolve(__dirname, "../../../design/tokens.css"), "utf8");

describe("aplicativo na tela de início", () => {
  it("as cores do manifesto são as dos tokens do tema claro", () => {
    expect(tokens).toContain(`--bg:${PWA_BACKGROUND}`);
    expect(tokens).toContain(`--pwa-theme:${PWA_THEME}`);
  });
  it("os ícones existem com o tamanho certo", () => {
    const size = (f: string) => { const b = fs.readFileSync(path.resolve(__dirname, "..", f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
    expect(size("public/icon-192.png")).toEqual([192, 192]);
    expect(size("public/icon-512.png")).toEqual([512, 512]);
    expect(size("app/apple-icon.png")).toEqual([180, 180]);
  });
});
