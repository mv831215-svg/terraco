import "server-only";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { dataDir, nowIso, read } from "./db";
import { DomainError } from "./store";
import { selfIntersects } from "../spray";
import defaults from "../data/spray-defaults.json"; // cópia de pulverizacao_padrao.json (tests/spray.test.ts confere)
import type { SprayPlan } from "../types";

const point = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
const ring = z.array(point).min(3).max(20000);
export const sprayInput = z.object({
  boundary: z.array(point).min(3).max(2000).nullable(),
  spots: z.array(z.object({ rings: z.array(ring).min(1).max(500), source: z.enum(["auto", "manual"]) })).max(3000),
  rate_l_ha: z.number().positive().max(200),
  sensitivity: z.enum(["baixa", "media", "alta"]),
  min_area_m2: z.number().min(0).max(10000),
  margin_m: z.number().min(0).max(20),
  mapped_m2: z.number().positive().nullable(),
});
const MAX_POINTS = 250_000;

// Um arquivo por projeto, fora do db.json: o desenho tem milhares de pontos e o db.json é lido a cada bloco do mapa.
// No Supabase é a tabela spray_plans.
const file = (projectId: string) => path.join(dataDir(), "spray", `${projectId}.json`);
const owns = (orgId: string, projectId: string) => read((db) => db.projects.some((p) => p.id === projectId && p.org_id === orgId));

/** O que está gravado; null se o projeto ainda não tem plano (ou é de outra empresa). */
export function storedPlan(orgId: string, projectId: string): SprayPlan | null {
  return owns(orgId, projectId) ? readPlan(orgId, projectId) : null;
}

/** Só para quem já tirou o projeto do banco desta empresa (evita reler o db.json a cada projeto). */
export function readPlan(orgId: string, projectId: string): SprayPlan | null {
  try {
    const plan = JSON.parse(fs.readFileSync(file(projectId), "utf8")) as SprayPlan;
    return plan.org_id === orgId ? plan : null;
  } catch {
    return null;
  }
}

/** Plano salvo do projeto ou um plano vazio com os valores iniciais. */
export function sprayPlan(orgId: string, projectId: string): SprayPlan {
  return storedPlan(orgId, projectId) ?? {
    project_id: projectId, org_id: orgId, boundary: null, spots: [], rate_l_ha: 10, sensitivity: "media",
    min_area_m2: defaults.mancha_minima_m2, margin_m: defaults.margem_m, mapped_m2: null, updated_at: "",
  };
}

export function saveSprayPlan(orgId: string, projectId: string, input: unknown): SprayPlan {
  const parsed = sprayInput.safeParse(input);
  if (!parsed.success) throw new DomainError("Dados da aplicação inválidos. Confira a taxa e os desenhos.");
  const data = parsed.data;
  if (data.spots.reduce((s, x) => s + x.rings.reduce((n, r) => n + r.length, 0), 0) > MAX_POINTS) throw new DomainError("Há pontos demais. Aumente o tamanho mínimo da mancha ou desenhe um talhão menor.");
  if (data.boundary && selfIntersects(data.boundary)) throw new DomainError("As linhas do talhão se cruzam. Desenhe de novo.");
  if (!owns(orgId, projectId)) throw new DomainError("Projeto não encontrado.", 404);
  const plan: SprayPlan = { ...data, project_id: projectId, org_id: orgId, updated_at: nowIso() };
  const target = file(projectId);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(plan));
  fs.renameSync(tmp, target); // escrita atômica
  return plan;
}
