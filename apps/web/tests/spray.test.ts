import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { saveSprayPlan, sprayPlan, storedPlan } from "@/lib/server/spray";
import { crc32, exportFiles, overlapping, ringArea, selfIntersects, shapefile, spotArea, summarize, toCsv, zip } from "@/lib/spray";
import defaults from "@/lib/data/spray-defaults.json";
import type { LngLat, SprayPlan } from "@/lib/types";
import { freshDb, newProject, setup } from "./helpers";

// quadrado de lado ``m`` metros perto de Boa Vista
const M = 1 / 111195; // graus por metro (latitude)
const square = (east: number, north: number, m: number): LngLat[] => {
  const x = -60.71 + (east * M) / Math.cos((2.869 * Math.PI) / 180), y = 2.869 + north * M;
  const dx = (m * M) / Math.cos((2.869 * Math.PI) / 180), dy = m * M;
  return [[x, y], [x + dx, y], [x + dx, y + dy], [x, y + dy]]; // anti-horário
};
const plan: SprayPlan = {
  project_id: "p", org_id: "o", boundary: square(0, 0, 100), mapped_m2: null, rate_l_ha: 10, sensitivity: "media", min_area_m2: 0.5, margin_m: 1, updated_at: "",
  spots: [{ rings: [square(10, 10, 20), square(15, 15, 5)], source: "auto" }, { rings: [square(50, 50, 10)], source: "manual" }],
};

describe("contas da aplicação localizada", () => {
  it("área com buraco, resumo e economia", () => {
    expect(ringArea(square(0, 0, 100))).toBeCloseTo(10000, -1);
    expect(spotArea(plan.spots[0])).toBeCloseTo(400 - 25, 0);
    const s = summarize(plan);
    expect(s.spots_m2).toBeCloseTo(475, 0);
    expect(s.spot_liters).toBeCloseTo(0.475, 2);
    expect(s.field_liters).toBeCloseTo(10, 1);
    expect(s.saving).toBeCloseTo(0.9525, 3);
    expect(summarize({ ...plan, boundary: null }).saving).toBeNull();
  });
  it("percebe desenho cruzado e mancha por cima de outra", () => {
    const [a, b, c, d] = square(0, 0, 10);
    expect(selfIntersects([a, b, c, d])).toBe(false);
    expect(selfIntersects([a, c, b, d])).toBe(true);
    expect(overlapping(plan.spots)).toBe(0);
    expect(overlapping([...plan.spots, { rings: [square(55, 55, 10)], source: "manual" }])).toBe(2);
  });
});

describe("arquivos para o drone", () => {
  it("Shapefile de polígonos: cabeçalho, contorno horário, buraco anti-horário e tabela", () => {
    const f = shapefile(plan.spots.map((s) => s.rings), [{ name: "ID", type: "N", length: 6 }], [[1], [2]]);
    const v = new DataView(f.shp.buffer);
    expect(v.getInt32(0)).toBe(9994);
    expect(v.getInt32(24) * 2).toBe(f.shp.length);
    expect(v.getInt32(32, true)).toBe(5);
    expect(new DataView(f.shx.buffer).getInt32(24) * 2).toBe(100 + 8 * 2);
    // 1º registro: 2 anéis de 5 pontos
    expect(v.getInt32(108 + 36, true)).toBe(2);
    expect(v.getInt32(108 + 40, true)).toBe(10);
    const first = 108 + 44 + 8;
    const signed = (start: number) => {
      const p = Array.from({ length: 5 }, (_, i) => [v.getFloat64(first + 16 * (start + i), true), v.getFloat64(first + 16 * (start + i) + 8, true)]);
      return p.slice(0, 4).reduce((s, [x, y], i) => s + (x - p[0][0]) * (p[i + 1][1] - p[0][1]) - (p[i + 1][0] - p[0][0]) * (y - p[0][1]), 0);
    };
    expect(signed(0)).toBeLessThan(0);
    expect(signed(5)).toBeGreaterThan(0);
    // .shx aponta para o 2º registro
    const offset = new DataView(f.shx.buffer).getInt32(108) * 2;
    expect(v.getInt32(offset)).toBe(2);
    const d = new DataView(f.dbf.buffer);
    expect(d.getUint32(4, true)).toBe(2);
    expect(f.dbf.length).toBe(d.getUint16(8, true) + 2 * d.getUint16(10, true) + 1);
    expect(new TextDecoder().decode(f.prj)).toContain("GCS_WGS_1984");
  });
  it("pacote: pasta DJI, KML, GeoJSON, planilha e instruções, sem sobrescrever exportações", () => {
    const files = exportFiles("Fazenda São João / talhão 3", plan, new Date(2026, 11, 1, 9, 5, 7));
    const names = files.map((f) => f.path);
    expect(names).toContain("DJI/ShapeFile/Fazenda_Sao_Joao_tal_manchas_20261201-090507.shp");
    expect(names.filter((n) => n.startsWith("DJI/ShapeFile/"))).toHaveLength(8); // manchas + talhão
    expect(names.filter((n) => /\.(kml|geojson|csv|txt)$/.test(n))).toHaveLength(4);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => /^[\x20-\x7e]+$/.test(n) && !n.includes(".."))).toBe(true);
    expect(toCsv(plan)).toContain("1;375,");
    const kml = new TextDecoder().decode(files.find((f) => f.path.endsWith(".kml"))!.data);
    expect(kml.match(/<innerBoundaryIs>/g)).toHaveLength(1);
  });
  it("ZIP com CRC correto e diretório central", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const z = zip([{ path: "a/b.txt", data: new TextEncoder().encode("oi") }]);
    const v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(v.getUint32(v.getUint32(z.length - 6, true), true)).toBe(0x02014b50);
  });
});

describe("plano salvo por projeto", () => {
  beforeEach(() => { freshDb(); });
  it("começa vazio, grava, e outra empresa não lê nem grava", async () => {
    const a = await setup({ name: "A" });
    const b = await setup({ name: "B" });
    const p = newProject(a);
    expect(storedPlan(a.org.id, p.id)).toBeNull();
    expect(sprayPlan(a.org.id, p.id).spots).toEqual([]);
    const { project_id: _p, org_id: _o, updated_at: _u, ...input } = plan;
    saveSprayPlan(a.org.id, p.id, input);
    expect(sprayPlan(a.org.id, p.id).spots).toHaveLength(2);
    expect(storedPlan(b.org.id, p.id)).toBeNull();
    expect(() => saveSprayPlan(b.org.id, p.id, input)).toThrow(/não encontrado/);
    expect(() => saveSprayPlan(a.org.id, p.id, { ...input, rate_l_ha: 0 })).toThrow(/inválidos/);
    const [q, r, s, t] = square(0, 0, 10);
    expect(() => saveSprayPlan(a.org.id, p.id, { ...input, boundary: [q, s, r, t] })).toThrow(/cruzam/);
  });
  it("os valores iniciais do painel são os do pipeline", () => {
    const pipeline = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../packages/pipeline/terraco_pipeline/pulverizacao_padrao.json"), "utf8"));
    expect(defaults.mancha_minima_m2).toBe(pipeline.mancha_minima_m2);
    expect(defaults.margem_m).toBe(pipeline.margem_m);
    expect(Object.keys(pipeline.sensibilidade)).toContain(defaults.sensibilidade);
  });
});
