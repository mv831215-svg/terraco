import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STAGE_LABEL, STAGE_ORDER } from "@/lib/stages";
import { PARAMS, SECTIONS, outOfRange } from "@/lib/profile-meta";
import systemProfiles from "@/lib/data/system-profiles.json";

const web = path.resolve(__dirname, "..");
const script = path.join(web, "scripts", "check-design.mjs");

describe("regras do design system (CLAUDE.md, regras 1 e 3)", () => {
  it("nenhum componente usa cor escrita à mão nem classe de cor do Tailwind padrão", () => {
    expect(execFileSync("node", [script], { cwd: web, encoding: "utf8" })).toMatch(/nenhuma cor escrita à mão/);
  });
  it("o guarda de fato pega violações", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guard-"));
    fs.mkdirSync(path.join(dir, "components"));
    fs.writeFileSync(path.join(dir, "components", "ruim.tsx"), `export const A = () => <button className="bg-green-600 text-gray-500">x</button>;\nexport const B = { color: "#ff0000" };\n`);
    const r = spawnSync("node", [script], { cwd: dir, encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/ruim\.tsx:1/);
    expect(r.stderr).toMatch(/ruim\.tsx:2/);
  });
  it("o Tailwind não tem paleta padrão: só os tokens", () => {
    const cfg = fs.readFileSync(path.join(web, "tailwind.config.ts"), "utf8");
    expect(cfg).toMatch(/presets: \[preset\]/);
    expect(cfg).toMatch(/theme: \{\s*colors: \{\s*transparent/);
  });
});

describe("etapas e perfis", () => {
  it("as 11 etapas, na ordem da especificação, todas com rótulo em português", () => {
    expect(STAGE_ORDER).toEqual(["photo_check", "align", "optimize", "point_cloud", "classify_ground", "dtm", "contours", "dsm", "orthomosaic", "vegetation_index", "export"]);
    for (const s of STAGE_ORDER) expect(STAGE_LABEL[s]).toMatch(/\S/);
    expect(STAGE_LABEL.deliver).toBe("Entrega ao cliente");
  });
  it("o JSON dos perfis do painel é o resolvido de perfis_padrao.json (herança aplicada)", () => {
    const raw = JSON.parse(fs.readFileSync(path.resolve(web, "../../packages/pipeline/terraco_pipeline/perfis_padrao.json"), "utf8")) as { perfis: Array<{ id: string; herda?: string; params?: Record<string, Record<string, unknown>>; pular?: string[] }> };
    const byId = new Map(raw.perfis.map((p) => [p.id, p]));
    const merge = (a: Record<string, Record<string, unknown>>, b: Record<string, Record<string, unknown>>) => {
      const out = structuredClone(a);
      for (const [stage, params] of Object.entries(b)) out[stage] = { ...(out[stage] ?? {}), ...params };
      return out;
    };
    const resolve = (id: string): Record<string, Record<string, unknown>> => {
      const p = byId.get(id)!;
      return p.herda ? merge(resolve(p.herda), p.params ?? {}) : structuredClone(p.params ?? {});
    };
    expect(systemProfiles.map((p) => p.id)).toEqual(raw.perfis.map((p) => p.id));
    for (const p of systemProfiles as Array<{ id: string; params: unknown; pular: string[] }>) {
      expect(p.params, p.id).toEqual(resolve(p.id));
      expect(p.pular ?? [], p.id).toEqual(byId.get(p.id)!.pular ?? []);
    }
  });
  it("todo parâmetro dos perfis do sistema tem nome, explicação de uma linha e seção no editor", () => {
    const stagesInSections = new Set(SECTIONS.flatMap((s) => s.stages));
    for (const p of systemProfiles as Array<{ id: string; params: Record<string, Record<string, unknown>> }>) {
      for (const [stage, params] of Object.entries(p.params)) {
        expect(stagesInSections.has(stage as never), `${p.id}/${stage} sem seção`).toBe(true);
        for (const key of Object.keys(params)) {
          const m = PARAMS[stage]?.[key];
          expect(m, `${p.id}/${stage}.${key} sem metadado`).toBeDefined();
          expect(m!.help.length).toBeGreaterThan(10);
          expect(m!.help).not.toMatch(/\n/);
        }
      }
    }
  });
  it("o valor recomendado de topografia_plana sempre está dentro da faixa segura", () => {
    const base = (systemProfiles as Array<{ id: string; params: Record<string, Record<string, unknown>> }>).find((p) => p.id === "topografia_plana")!;
    for (const [stage, params] of Object.entries(base.params)) for (const [k, v] of Object.entries(params)) expect(outOfRange(PARAMS[stage][k], v), `${stage}.${k}=${String(v)}`).toBe(false);
    expect(outOfRange(PARAMS.contours.intervalo_m, 50)).toBe(true);
    expect(outOfRange(PARAMS.contours.intervalo_m, 1)).toBe(false);
    expect(outOfRange(undefined, 1)).toBe(false);
  });
});
