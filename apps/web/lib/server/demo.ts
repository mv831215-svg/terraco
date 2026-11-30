import "server-only";
import fs from "node:fs";
import path from "node:path";
import { mutate, newId, nowIso } from "./db";
import { hashPassword } from "./auth";
import { audit, log, sha256 } from "./store";
import { putFile } from "./storage";
import { STAGE_ORDER } from "../stages";
import type { DB, Job, Org, Project, Stage, User } from "../types";

export const DEMO_EMAIL = "demo@terraco.test";
export const DEMO_PASSWORD = "demo1234";
const assets = () => path.join(process.cwd(), "demo-assets");

export const demoEnabled = () => process.env.TERRACO_DEMO !== "0";

/** Conta de demonstração com projetos em vários estados (e arquivos leves reais, gerados pelo pipeline em --dry-run). */
export function seedDemo(): { user: User; org: Org } {
  if (!demoEnabled()) throw new Error("Modo demonstração desligado.");
  return mutate((db) => {
    const found = db.users.find((u) => u.email === DEMO_EMAIL);
    if (found) {
      const org = db.organizations.find((o) => db.memberships.some((m) => m.user_id === found.id && m.org_id === o.id))!;
      db.machines.filter((m) => m.org_id === org.id && m.name === "Marcos-PC").forEach((m) => { m.last_seen_at = nowIso(); });
      return { user: found, org };
    }
    const user: User = { id: newId(), email: DEMO_EMAIL, password_hash: hashPassword(DEMO_PASSWORD), full_name: "Marcos Souza", created_at: nowIso() };
    const org: Org = { id: newId(), name: "Topografia Exemplo", parent_org_id: null, plan: "empresa", brand_name: null, brand_logo_url: null, brand_color: null, created_at: nowIso() };
    db.users.push(user); db.organizations.push(org);
    db.memberships.push({ org_id: org.id, user_id: user.id, role: "owner" });
    db.subscriptions.push({ org_id: org.id, plan: "empresa", machines_limit: 3, status: "active", current_period_end: new Date(Date.now() + 20 * 864e5).toISOString() });
    audit(db, org.id, user.id, "org.create", "organization", org.id);
    build(db, org, user);
    return { user, org };
  });
}

function machine(db: DB, org: Org, name: string, status: "online" | "offline", license: "active" | "trial" | "demo", extra: Partial<DB["machines"][number]> = {}) {
  const m = {
    id: newId(), org_id: org.id, name, os: "Windows 11", cpu: "Intel Core i7-12700", gpu: "NVIDIA RTX 3060", ram_gb: 32, metashape_version: "2.3.2", license_status: license,
    agent_version: "0.1.0", status, free_disk_gb: 412, last_seen_at: status === "online" ? nowIso() : new Date(Date.now() - 3 * 3600e3).toISOString(),
    agent_token_hash: sha256(newId()), revoked_at: null, current_job_id: null, created_at: nowIso(), ...extra,
  };
  db.machines.push(m);
  return m;
}

function job(db: DB, p: Project, stage: Stage, status: Job["status"], extra: Partial<Job> = {}): Job {
  const j: Job = {
    id: newId(), org_id: p.org_id, project_id: p.id, machine_id: p.machine_id, stage, status, progress: status === "done" ? 100 : 0, eta_seconds: null,
    started_at: status === "queued" ? null : new Date(Date.now() - 600e3).toISOString(), finished_at: status === "done" ? nowIso() : null, attempt: 1,
    position: db.jobs.length + 1, error_message: null, metrics: {}, cancel_requested: false, options: {}, created_at: nowIso(), ...extra,
  };
  db.jobs.push(j);
  return j;
}

function project(db: DB, org: Org, user: User, m: ReturnType<typeof machine>, name: string, p: Partial<Project>, clientId: string | null, profileId: string): Project {
  const x: Project = {
    id: newId(), org_id: org.id, client_id: clientId, machine_id: m.id, profile_id: profileId, name, location_name: null, photos_count: 0, local_path: null, area_ha: null,
    crs_epsg: null, gsd_cm: null, status: "draft", current_stage: null, paused: false, archived_at: null, created_by: user.id, created_at: nowIso(), updated_at: nowIso(), ...p,
  };
  db.projects.push(x);
  return x;
}

function build(db: DB, org: Org, user: User) {
  const dir = assets();
  const meta = JSON.parse(fs.readFileSync(path.join(dir, "demo.json"), "utf8"));
  const marcos = machine(db, org, "Marcos-PC", "online", "active");
  machine(db, org, "Notebook-Campo", "offline", "trial", { gpu: null, ram_gb: 16, cpu: "Intel Core i5-1135G7", free_disk_gb: 38 });
  const fazenda = { id: newId(), org_id: org.id, name: "Fazenda Boa Vista", document: "12.345.678/0001-90", email: "contato@boavista.example", phone: "(95) 99999-0001", notes: null, created_at: nowIso() };
  const prefeitura = { id: newId(), org_id: org.id, name: "Prefeitura de Cantá", document: null, email: "obras@canta.example", phone: null, notes: null, created_at: nowIso() };
  db.clients.push(fazenda, prefeitura);
  const plana = db.processing_profiles.find((x) => x.slug === "topografia_plana")!.id;
  const urbana = db.processing_profiles.find((x) => x.slug === "obra_urbana")!.id;

  // 1) Concluído com alerta a conferir, com arquivos de verdade
  const p1 = project(db, org, user, marcos, "Levantamento Fazenda Boa Vista", {
    location_name: "Boa Vista/RR", photos_count: meta.photo_check.n_photos, area_ha: meta.photo_check.area_ha_est, crs_epsg: meta.photo_check.suggested_epsg,
    gsd_cm: meta.photo_check.gsd_cm, status: "needs_review", current_stage: "export", local_path: "D:\\Voos\\2024-10-12_BoaVista",
  }, fazenda.id, plana);
  for (const s of STAGE_ORDER) {
    job(db, p1, s, "done", { metrics: s === "contours" ? { contours: meta.contours } : s === "export" ? { preview_bounds: meta.preview_bounds } : s === "photo_check" ? { ...meta.photo_check } : {} });
  }
  const outs: Array<[string, string, string | null]> = [
    ["preview_png", "Levantamento_Fazenda_Boa_Vista_previa.webp", "previa.webp"], ["contours_geojson", "Levantamento_Fazenda_Boa_Vista_curvas.geojson", "curvas.geojson"],
    ["comparison_png", "Levantamento_Fazenda_Boa_Vista_curvas_comparacao.png", "comparacao.png"],
    ["orthomosaic_tif", "Levantamento_Fazenda_Boa_Vista_ortomosaico.tif", null], ["dtm_tif", "Levantamento_Fazenda_Boa_Vista_MDT.tif", null], ["dsm_tif", "Levantamento_Fazenda_Boa_Vista_MDS.tif", null],
    ["contours_shp", "Levantamento_Fazenda_Boa_Vista_curvas_shp.zip", null], ["contours_dxf", "Levantamento_Fazenda_Boa_Vista_curvas.dxf", null],
    ["vari_color_tif", "Levantamento_Fazenda_Boa_Vista_VARI_cores.tif", null], ["project_psx", "Levantamento_Fazenda_Boa_Vista.psx", null],
  ];
  const fake = { orthomosaic_tif: 1_820_000_000, dtm_tif: 412_000_000, dsm_tif: 418_000_000, contours_shp: 2_400_000, contours_dxf: 6_900_000, vari_color_tif: 380_000_000, project_psx: 14_500_000_000 };
  for (const [type, filename, file] of outs) {
    const id = newId();
    let size: number | null = (fake as Record<string, number>)[type] ?? null;
    let storage: string | null = null;
    if (file) { const buf = fs.readFileSync(path.join(dir, file)); putFile(id, buf); storage = id; size = buf.length; }
    db.outputs.push({ id, org_id: org.id, project_id: p1.id, type, filename, size_bytes: size, sha256: sha256(filename), local_path: `D:\\Voos\\2024-10-12_BoaVista\\saida\\${filename}`, storage_path: storage, machine_id: marcos.id, created_at: nowIso() });
  }
  for (const a of meta.alerts as Array<{ code: string; severity: "info" | "warning" | "danger"; title: string; message: string }>) {
    if (!["CONTOUR_RESULT", "CONTOUR_TERRAIN_CORRECTED", "NO_GCP"].includes(a.code)) continue;
    db.alerts.push({ id: newId(), org_id: org.id, project_id: p1.id, job_id: null, code: a.code, severity: a.severity, title: a.title, message: a.message, data: {}, created_at: nowIso(), resolved_at: null, resolved_by: null });
  }
  log(db, p1, "info", "Etapa “photo_check” concluída."); log(db, p1, "info", "Etapa “contours” concluída."); log(db, p1, "warning", "CONTOUR_TERRAIN_CORRECTED: " + (meta.alerts.find((a: { code: string }) => a.code === "CONTOUR_TERRAIN_CORRECTED")?.message ?? ""));

  // 2) Em processamento
  const p2 = project(db, org, user, marcos, "Loteamento Vista Alegre", { location_name: "Cantá/RR", photos_count: 188, area_ha: 36.4, crs_epsg: 31974, gsd_cm: 2.1, status: "running", current_stage: "classify_ground", local_path: "D:\\Voos\\2024-11-03_VistaAlegre" }, prefeitura.id, urbana);
  for (const s of ["photo_check", "align", "optimize", "point_cloud"] as Stage[]) job(db, p2, s, "done");
  job(db, p2, "classify_ground", "running", { progress: 42, eta_seconds: 95 });
  marcos.status = "busy";

  // 3) Falhou
  const p3 = project(db, org, user, marcos, "Escola Municipal — terraplenagem", { location_name: "Boa Vista/RR", photos_count: 64, area_ha: 2.2, crs_epsg: 31974, gsd_cm: 1.6, status: "failed", current_stage: "align" }, prefeitura.id, urbana);
  job(db, p3, "photo_check", "done");
  job(db, p3, "align", "failed", { error_message: "Nenhuma foto alinhou. Confira a sobreposição e o foco das fotos.", progress: 35 });
  db.alerts.push({ id: newId(), org_id: org.id, project_id: p3.id, job_id: null, code: "ALIGN_PARTIAL", severity: "danger", title: "Alinhamento parcial", message: "41 de 64 fotos não alinharam.", data: {}, created_at: nowIso(), resolved_at: null, resolved_by: null });
  log(db, p3, "error", "Etapa “align” falhou: Nenhuma foto alinhou. Confira a sobreposição e o foco das fotos.");

  // 4) Rascunho esperando a pasta das fotos
  const p4 = project(db, org, user, marcos, "Estrada Vicinal 12", { status: "draft" }, fazenda.id, plana);
  job(db, p4, "photo_check", "queued");
  log(db, p4, "info", "Projeto criado. A máquina Marcos-PC vai pedir a pasta das fotos.");
}
