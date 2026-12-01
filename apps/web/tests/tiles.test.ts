import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";

const route = fs.readFileSync(path.resolve(__dirname, "../app/api/tiles/[project]/[z]/[x]/[y]/route.ts"), "utf8");

describe("mapa em alta resolução", () => {
  it("o bloco vazio é totalmente transparente (senão aparecem retângulos coloridos em volta do levantamento)", () => {
    const png = Buffer.from(/const EMPTY = Buffer\.from\("([^"]+)"/.exec(route)![1], "base64");
    const idat = png.indexOf("IDAT");
    const pixels = zlib.inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    expect(png.readUInt8(25)).toBe(6); // RGBA
    expect([...pixels.subarray(1)]).toEqual([0, 0, 0, 0]); // o 1º byte é o filtro da linha
  });
});
