import "server-only";
import { read } from "./db";
import { getFile, signedUrl } from "./storage";
import { STAGE_ORDER } from "@/lib/stages";
import type { Job, JobStatus, Project, Stage } from "@/lib/types";

export type CardStage = "orthomosaic" | "dtm" | "contours" | "vegetation_index";
export type StageState = JobStatus | "pending";

export interface Showcase {
  project: Project;
  done: number;
  total: number;
  previewUrl: string | null;
  contourPaths: string[]; // caminhos SVG num quadro 1000 × 800
  contours: { depois: number; comprimento_km: number } | null;
  stages: Record<CardStage, StageState>;
}

const MAX_POINTS = 6000;

/** Curvas limpas do GeoJSON (a nuvem recebe esse arquivo leve) desenhadas num quadro SVG, sem as linhas brutas. */
export function contourPaths(geojson: string, width = 1000, height = 800): string[] {
  let lines: [number, number][][];
  try {
    const data = JSON.parse(geojson) as { features?: { properties?: { tipo?: string }; geometry?: { type?: string; coordinates?: [number, number][] } }[] };
    lines = (data.features ?? [])
      .filter((f) => f.properties?.tipo !== "BRUTA" && f.geometry?.type === "LineString")
      .map((f) => f.geometry!.coordinates!)
      .filter((c) => Array.isArray(c) && c.length > 1);
  } catch {
    return [];
  }
  const all = lines.flat();
  if (!all.length) return [];
  const k = Math.cos((all[0][1] * Math.PI) / 180); // graus de longitude encolhem com a latitude
  const xs = all.map((p) => p[0] * k), ys = all.map((p) => -p[1]);
  const min = (v: number[]) => v.reduce((a, b) => Math.min(a, b), Infinity);
  const max = (v: number[]) => v.reduce((a, b) => Math.max(a, b), -Infinity);
  const [x0, x1, y0, y1] = [min(xs), max(xs), min(ys), max(ys)];
  const scale = Math.max(width / (x1 - x0 || 1), height / (y1 - y0 || 1)); // preenche o cartão
  const dx = (width - (x1 - x0) * scale) / 2, dy = (height - (y1 - y0) * scale) / 2;
  const step = Math.max(1, Math.ceil(all.length / MAX_POINTS));
  return lines.map((line) =>
    line
      .filter((_, i) => i % step === 0 || i === line.length - 1)
      .map(([lon, lat], i) => `${i ? "L" : "M"}${((lon * k - x0) * scale + dx).toFixed(1)} ${((-lat - y0) * scale + dy).toFixed(1)}`)
      .join(""),
  );
}

/** O "último levantamento" da visão geral: o projeto mais recente com prévia; senão, o mais adiantado e recente. */
export function showcase(orgId: string): Showcase | null {
  const found = read((db) => {
    const projects = db.projects.filter((p) => p.org_id === orgId && !p.archived_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    const output = (projectId: string, type: string) => db.outputs.find((o) => o.project_id === projectId && o.type === type && o.storage_path);
    const project = projects.find((p) => output(p.id, "preview_png"))
      ?? projects.find((p) => db.jobs.some((j) => j.project_id === p.id && j.status === "done"))
      ?? projects[0];
    if (!project) return null;
    return {
      project,
      jobs: db.jobs.filter((j) => j.project_id === project.id),
      skips: db.processing_profiles.find((x) => x.id === project.profile_id)?.skip_stages ?? [],
      preview: output(project.id, "preview_png"),
      geo: output(project.id, "contours_geojson"),
    };
  });
  if (!found) return null;
  const { project, jobs, skips, preview, geo } = found;
  const latest = (stage: Stage): Job | undefined => [...jobs].reverse().find((j) => j.stage === stage);
  const active = STAGE_ORDER.filter((s) => !skips.includes(s));
  const state = (s: CardStage): StageState => (skips.includes(s) ? "skipped" : latest(s)?.status ?? "pending");
  const metrics = latest("contours")?.metrics["contours"] as { depois: number; comprimento_km: number } | undefined;
  const file = geo ? getFile(geo.storage_path!) : null;
  return {
    project,
    done: active.filter((s) => latest(s)?.status === "done").length,
    total: active.length,
    previewUrl: preview ? signedUrl(preview.id, "GET", 900) : null,
    contourPaths: file ? contourPaths(file.toString("utf8")) : [],
    contours: metrics ?? null,
    stages: { orthomosaic: state("orthomosaic"), dtm: state("dtm"), contours: state("contours"), vegetation_index: state("vegetation_index") },
  };
}
