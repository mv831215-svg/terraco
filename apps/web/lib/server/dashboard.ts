import "server-only";
import { read } from "./db";
import { localMode } from "./local";
import { readPlan } from "./spray";
import { signedUrl } from "./storage";
import { tileSet } from "./tiles";
import { summarize } from "../spray";
import type { DB, Project } from "../types";

const MAPPED = new Set(["done", "delivered", "needs_review"]);
const active = (db: DB, orgId: string) => db.projects.filter((p) => p.org_id === orgId && !p.archived_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
const previewOf = (db: DB, projectId: string) => db.outputs.find((o) => o.project_id === projectId && o.type === "preview_png" && o.storage_path);
const metricsOf = (db: DB, projectId: string, stage: string) => [...db.jobs].reverse().find((j) => j.project_id === projectId && j.stage === stage && j.status === "done")?.metrics ?? {};
const cornersOf = (db: DB, projectId: string) =>
  ([...db.jobs].reverse().find((j) => j.project_id === projectId && j.stage === "export" && j.status === "done" && j.metrics["preview_bounds"])?.metrics["preview_bounds"] as [number, number][] | undefined) ?? null;

/** Prévia do levantamento mais recente (cartão do menu lateral). */
export function latestPreview(orgId: string): { id: string; name: string; url: string } | null {
  return read((db) => {
    for (const p of active(db, orgId)) {
      const o = previewOf(db, p.id);
      if (o) return { id: p.id, name: p.name, url: signedUrl(o.id, "GET", 900) };
    }
    return null;
  });
}

/** Centro do mapa do levantamento mais recente, para a previsão do tempo. */
export function projectCenter(orgId: string): { lat: number; lon: number; name: string } | null {
  return read((db) => {
    for (const p of active(db, orgId)) {
      const c = cornersOf(db, p.id);
      if (c?.length) return { lon: c.reduce((s, x) => s + x[0], 0) / c.length, lat: c.reduce((s, x) => s + x[1], 0) / c.length, name: p.location_name || p.name };
    }
    return null;
  });
}

/** Cada projeto com a prévia e o plano de pulverização. */
export function sprayRows(orgId: string) {
  const projects = read((db) => active(db, orgId).map((p) => {
    const o = previewOf(db, p.id);
    return { p, preview: o ? signedUrl(o.id, "GET", 900) : null };
  }));
  return projects.map(({ p, preview }) => {
    const plan = readPlan(orgId, p.id);
    return { project: p, preview, plan, summary: plan ? summarize(plan) : null };
  });
}

export function dashboard(orgId: string, days: number) {
  const rows = sprayRows(orgId).filter((r) => !days || Date.now() - new Date(r.project.updated_at).getTime() < days * 864e5);
  const projects: Project[] = rows.map((r) => r.project);
  const mapped = projects.filter((p) => MAPPED.has(p.status));
  const sprayed = rows.filter((r) => r.summary && r.summary.count > 0);
  // destaque: o plano de pulverização mexido por último; sem nenhum, o levantamento mais recente com prévia
  const chosen = [...sprayed].sort((a, b) => b.plan!.updated_at.localeCompare(a.plan!.updated_at))[0] ?? rows.find((r) => r.preview) ?? null;
  return read((db) => {
    const names = new Map(projects.map((p) => [p.id, p.name]));
    const featured = chosen && {
      ...chosen,
      align: metricsOf(db, chosen.project.id, "align") as { total?: number; aligned?: number },
      cloud: metricsOf(db, chosen.project.id, "point_cloud") as { points?: number; quality?: string },
      contours: (metricsOf(db, chosen.project.id, "contours")["contours"] as { antes: number; depois: number; comprimento_km: number } | undefined) ?? null,
      corners: cornersOf(db, chosen.project.id),
      tiles: localMode() ? tileSet(orgId, chosen.project.id) : null,
    };
    return {
      rows, projects, featured, names,
      done: mapped.length,
      working: projects.filter((p) => p.status === "running" || p.status === "queued" || p.status === "draft").length,
      areaHa: mapped.reduce((s, p) => s + (p.area_ha ?? 0), 0),
      sprayM2: sprayed.reduce((s, r) => s + r.summary!.spots_m2, 0),
      spraySpots: sprayed.reduce((s, r) => s + r.summary!.count, 0),
      sprayProjects: sprayed.length,
      alerts: db.alerts.filter((a) => a.org_id === orgId && names.has(a.project_id))
        .sort((a, b) => Number(Boolean(a.resolved_at)) - Number(Boolean(b.resolved_at)) || b.created_at.localeCompare(a.created_at)),
      jobs: db.jobs.filter((j) => j.org_id === orgId && (j.status === "running" || j.status === "queued")),
      machines: db.machines.filter((m) => m.org_id === orgId && !m.revoked_at),
    };
  });
}
