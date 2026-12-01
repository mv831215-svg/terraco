import "server-only";
import { z } from "zod";
import { mutate, newId, nowIso, read } from "./db";
import { DomainError, enqueueJob, log, machineByToken, nextStageAfter, pairMachine, refreshReviewState } from "./store";
import { signedUrl } from "./storage";
import { localMode, retireOtherMachines } from "./local";
import type { DB, Job, Project, Stage } from "../types";

// API entre agente e painel (/api/agent/*). Autenticação: Authorization: Bearer <agent_token> (o banco guarda só o hash).
// Contrato: docs/especificacao.md, "API entre agente e painel".

export interface AgentRequest { method: string; route: string; headers: Record<string, string>; body: unknown; origin: string; clientKey: string }
export interface AgentResponse { status: number; data: unknown }

const stage = z.enum(["photo_check", "align", "optimize", "point_cloud", "classify_ground", "dtm", "contours", "dsm", "orthomosaic", "vegetation_index", "export", "deliver"]);
const pair = z.object({
  code: z.string().regex(/^\d{6}$/, "O código tem 6 dígitos."),
  machine: z.object({ name: z.string().max(80).optional(), os: z.string().max(120).optional(), cpu: z.string().max(200).optional(), gpu: z.string().max(200).nullable().optional(), ram_gb: z.number().nullable().optional(), metashape_version: z.string().nullable().optional(), agent_version: z.string().max(40).optional() }).default({}),
});
const heartbeat = z.object({ status: z.enum(["online", "busy", "offline"]), license_status: z.enum(["active", "trial", "demo", "missing"]), current_job_id: z.string().nullable().optional(), free_disk_gb: z.number().nonnegative().nullable().optional() });
const start = z.object({ stage });
const progress = z.object({ stage, percent: z.number().min(0).max(100), eta_seconds: z.number().int().nonnegative().nullable().optional(), message: z.string().max(300).optional() });
const alerts = z.array(z.object({ code: z.string().min(1).max(60), severity: z.enum(["info", "warning", "danger"]), title: z.string().max(200), message: z.string().max(1000), data: z.record(z.unknown()).default({}) })).max(100);
const outputs = z.object({ type: z.string().min(1).max(40), filename: z.string().min(1).max(260), size_bytes: z.number().int().nonnegative().nullable().optional(), sha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional(), local_path: z.string().max(1000).nullable().optional(), upload: z.boolean().default(false) });
const finish = z.object({ status: z.enum(["done", "failed", "skipped"]), metrics: z.record(z.unknown()).default({}), error_message: z.string().max(2000).optional() });
const newProject = z.object({ name: z.string().min(1).max(200), local_path: z.string().max(1000).nullable().optional(), photos_count: z.number().int().nonnegative().default(0), profile_id: z.string().nullable().optional(), client_id: z.string().nullable().optional() });

// --- limites de taxa (em memória: suficiente para um servidor; em produção, no gateway) ---------------------
const g = globalThis as unknown as { __tprog?: Map<string, number>; __tpair?: Map<string, number[]> };
const lastProgress = (g.__tprog ??= new Map());
const pairFails = (g.__tpair ??= new Map());
export const PROGRESS_MIN_INTERVAL_MS = 500;
export const PAIR_MAX_FAILS_PER_MIN = 10;

const ok = (data: unknown, status = 200): AgentResponse => ({ status, data });
const err = (status: number, message: string): AgentResponse => ({ status, data: { error: message } });

function parse<S extends z.ZodTypeAny>(schema: S, body: unknown): z.output<S> {
  const r = schema.safeParse(body);
  if (!r.success) throw new DomainError(r.error.issues.map((i) => `${i.path.join(".") || "corpo"}: ${i.message}`).join("; "), 422);
  return r.data;
}

export async function handleAgent(req: AgentRequest): Promise<AgentResponse> {
  try {
    const h = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), v]));
    if (req.route === "/pair" && req.method === "POST") return doPair(req);
    const token = (h["authorization"] ?? "").replace(/^Bearer\s+/i, "").trim();
    const machine = machineByToken(token);
    if (!machine) return err(401, "Token inválido ou revogado.");

    const key = h["idempotency-key"];
    if (key) {
      const hit = read((db) => db.idempotency[`${machine.id}:${key}`]);
      if (hit) return { status: hit.status, data: hit.data };
    }
    const res = await route(req, machine.id);
    if (key && res.status < 300) {
      mutate((db) => {
        db.idempotency[`${machine.id}:${key}`] = { status: res.status, data: res.data };
        const keys = Object.keys(db.idempotency);
        if (keys.length > 2000) for (const k of keys.slice(0, keys.length - 2000)) delete db.idempotency[k];
      });
    }
    return res;
  } catch (e) {
    if (e instanceof DomainError) return err(e.status, e.message);
    console.error("Erro na API do agente", e);
    return err(500, "Erro interno.");
  }
}

function doPair(req: AgentRequest): AgentResponse {
  const now = Date.now();
  const fails = (pairFails.get(req.clientKey) ?? []).filter((t: number) => now - t < 60_000);
  if (fails.length >= PAIR_MAX_FAILS_PER_MIN) return err(429, "Muitas tentativas. Espere um minuto.");
  const body = parse(pair, req.body);
  try {
    const r = pairMachine(body.code, body.machine);
    if (localMode()) retireOtherMachines(r.org.id, r.machine_id);
    return ok({ machine_id: r.machine_id, agent_token: r.agent_token, org: { id: r.org.id, name: r.org.name, brand_name: r.org.brand_name, brand_color: r.org.brand_color } });
  } catch (e) {
    fails.push(now);
    pairFails.set(req.clientKey, fails);
    throw e;
  }
}

async function route(req: AgentRequest, machineId: string): Promise<AgentResponse> {
  const { method, route: r } = req;
  if (r === "/heartbeat" && method === "POST") {
    const b = parse(heartbeat, req.body);
    mutate((db) => {
      const m = db.machines.find((x) => x.id === machineId)!;
      Object.assign(m, { status: b.status, license_status: b.license_status, current_job_id: b.current_job_id ?? null, free_disk_gb: b.free_disk_gb ?? m.free_disk_gb, last_seen_at: nowIso() });
    });
    const pending = read((db) => db.jobs.filter((j) => j.status === "queued" && (j.machine_id === null || j.machine_id === machineId)).length);
    return ok({ server_time: nowIso(), pending_jobs: pending });
  }
  if (r === "/projects" && method === "POST") return ok(createFromAgent(machineId, parse(newProject, req.body)));
  if (r === "/jobs/next" && method === "GET") return nextJob(machineId, req.origin);
  const m = /^\/jobs\/([0-9a-f-]{36})\/(start|progress|alerts|outputs|finish)$/.exec(r);
  if (m && method === "POST") {
    const [, jobId, action] = m;
    const owns = read((db) => db.jobs.find((j) => j.id === jobId)?.machine_id);
    const exists = read((db) => db.jobs.some((j) => j.id === jobId));
    if (!exists) return err(404, "Etapa não encontrada.");
    const orgOk = read((db) => { const j = db.jobs.find((x) => x.id === jobId)!; return db.machines.find((x) => x.id === machineId)!.org_id === j.org_id; });
    if (!orgOk || (owns && owns !== machineId)) return err(403, "Esta etapa não é desta máquina.");
    if (action === "start") return jobStart(jobId, machineId, parse(start, req.body));
    if (action === "progress") return jobProgress(jobId, parse(progress, req.body));
    if (action === "alerts") return jobAlerts(jobId, parse(alerts, req.body));
    if (action === "outputs") return jobOutputs(jobId, parse(outputs, req.body), req.origin);
    return jobFinish(jobId, machineId, parse(finish, req.body));
  }
  return err(404, "Rota não encontrada.");
}

// --------------------------------------------------------------------------------------------
function nextJob(machineId: string, origin: string): AgentResponse {
  return mutate((db) => {
    const machine = db.machines.find((x) => x.id === machineId)!;
    const busyProjects = new Set(db.jobs.filter((j) => j.status === "running").map((j) => j.project_id));
    const cand = db.jobs
      .filter((j) => j.status === "queued" && j.org_id === machine.org_id && (j.machine_id === null || j.machine_id === machineId))
      .filter((j) => { const p = db.projects.find((x) => x.id === j.project_id); return p && !p.paused && !p.archived_at && !busyProjects.has(p.id); })
      .sort((a, b) => a.position - b.position)[0];
    if (!cand) return { status: 204, data: null };
    cand.machine_id = machineId;
    const p = db.projects.find((x) => x.id === cand.project_id)!;
    const prof = db.processing_profiles.find((x) => x.id === p.profile_id);
    return ok({
      id: cand.id, project_id: p.id, project_name: p.name, stage: cand.stage, attempt: cand.attempt, local_path: p.local_path,
      profile_id: prof?.slug ?? prof?.id ?? "topografia_plana", profile: prof ? { params: prof.params, pular: prof.skip_stages } : null,
      options: cand.options, origin,
    });
  });
}

function createFromAgent(machineId: string, b: z.output<typeof newProject>) {
  return mutate((db) => {
    const machine = db.machines.find((x) => x.id === machineId)!;
    const prof = b.profile_id ? db.processing_profiles.find((p) => (p.id === b.profile_id || p.slug === b.profile_id) && (p.org_id === null || p.org_id === machine.org_id)) : db.processing_profiles.find((p) => p.org_id === null && p.is_default);
    const p: Project = {
      id: newId(), org_id: machine.org_id, client_id: b.client_id && db.clients.some((c) => c.id === b.client_id && c.org_id === machine.org_id) ? b.client_id : null,
      machine_id: machineId, profile_id: prof?.id ?? null, name: b.name, location_name: null, photos_count: b.photos_count, local_path: b.local_path ?? null,
      area_ha: null, crs_epsg: null, gsd_cm: null, status: "draft", current_stage: null, paused: false, archived_at: null, created_by: null, created_at: nowIso(), updated_at: nowIso(),
    };
    db.projects.push(p);
    enqueueJob(db, p, "photo_check");
    log(db, p, "info", `Projeto criado pela máquina ${machine.name}.`);
    return { project_id: p.id };
  });
}

function jobStart(jobId: string, machineId: string, b: z.output<typeof start>): AgentResponse {
  mutate((db) => {
    const j = db.jobs.find((x) => x.id === jobId)!;
    const p = db.projects.find((x) => x.id === j.project_id)!;
    const m = db.machines.find((x) => x.id === machineId)!;
    Object.assign(j, { status: "running", started_at: nowIso(), finished_at: null, progress: 0, eta_seconds: null, machine_id: machineId, error_message: null, cancel_requested: false });
    if (j.stage !== "deliver") { p.status = "running"; p.current_stage = b.stage; }
    p.updated_at = nowIso();
    m.status = "busy"; m.current_job_id = j.id; m.last_seen_at = nowIso();
    log(db, p, "info", `Etapa “${j.stage}” iniciada (tentativa ${j.attempt}) em ${m.name}.`);
  });
  return ok({ ok: true });
}

function jobProgress(jobId: string, b: z.output<typeof progress>): AgentResponse {
  const now = Date.now();
  const last = lastProgress.get(jobId) ?? 0;
  if (b.percent < 100 && b.percent > 0 && now - last < PROGRESS_MIN_INTERVAL_MS) return err(429, "Muitas atualizações de progresso. Envie no máximo uma a cada 2 s.");
  lastProgress.set(jobId, now);
  return mutate((db) => {
    const j = db.jobs.find((x) => x.id === jobId)!;
    if (j.status === "running") {
      j.progress = b.percent; j.eta_seconds = b.eta_seconds ?? null;
      const msg = b.message ?? "";
      if (msg && j.metrics["last_message"] !== msg) {
        j.metrics = { ...j.metrics, last_message: msg };
        const p = db.projects.find((x) => x.id === j.project_id)!;
        log(db, p, "info", `[${j.stage}] ${msg}`);
      }
    }
    return ok({ cancel: j.cancel_requested });
  });
}

function jobAlerts(jobId: string, list: z.output<typeof alerts>): AgentResponse {
  mutate((db) => {
    const j = db.jobs.find((x) => x.id === jobId)!;
    const p = db.projects.find((x) => x.id === j.project_id)!;
    for (const a of list) {
      db.alerts.push({ id: newId(), org_id: j.org_id, project_id: j.project_id, job_id: j.id, code: a.code, severity: a.severity, title: a.title, message: a.message, data: a.data, created_at: nowIso(), resolved_at: null, resolved_by: null });
      log(db, p, a.severity === "danger" ? "error" : a.severity === "warning" ? "warning" : "info", `${a.code}: ${a.message}`);
    }
  });
  return ok({ ok: true });
}

function jobOutputs(jobId: string, b: z.output<typeof outputs>, origin: string): AgentResponse {
  const out = mutate((db) => {
    const j = db.jobs.find((x) => x.id === jobId)!;
    let o = db.outputs.find((x) => x.project_id === j.project_id && x.filename === b.filename && x.type === b.type);
    if (o) {
      Object.assign(o, { size_bytes: b.size_bytes ?? o.size_bytes, sha256: b.sha256 ?? o.sha256, local_path: b.local_path ?? o.local_path });
      if (b.sha256 && o.sha256 !== b.sha256) o.storage_path = null; // o arquivo mudou: o da nuvem ficou velho
    } else {
      o = { id: newId(), org_id: j.org_id, project_id: j.project_id, type: b.type, filename: b.filename, size_bytes: b.size_bytes ?? null, sha256: b.sha256 ?? null, local_path: b.local_path ?? null, storage_path: null, machine_id: j.machine_id, created_at: nowIso() };
      db.outputs.push(o);
    }
    return o;
  });
  const data: Record<string, unknown> = { output_id: out.id };
  if (b.upload) data.upload_url = origin + signedUrl(out.id, "PUT", 900);
  return ok(data);
}

const PROJECT_FROM_METRICS: Record<string, (p: Project, m: Record<string, unknown>) => void> = {
  photo_check(p, m) {
    if (typeof m.n_photos === "number") p.photos_count = m.n_photos;
    if (typeof m.gsd_cm === "number") p.gsd_cm = m.gsd_cm;
    if (typeof m.suggested_epsg === "number") p.crs_epsg = m.suggested_epsg;
    if (typeof m.area_ha_est === "number") p.area_ha = Math.round(m.area_ha_est * 10) / 10;
  },
  align(p, m) {
    if (typeof m.crs_epsg === "number") p.crs_epsg = m.crs_epsg;
  },
};

function jobFinish(jobId: string, machineId: string, b: z.output<typeof finish>): AgentResponse {
  return mutate((db: DB) => {
    const j = db.jobs.find((x) => x.id === jobId) as Job;
    const p = db.projects.find((x) => x.id === j.project_id)!;
    const m = db.machines.find((x) => x.id === machineId)!;
    Object.assign(j, { status: b.status, finished_at: nowIso(), metrics: { ...j.metrics, ...b.metrics }, error_message: b.error_message ?? null, progress: b.status === "failed" ? j.progress : 100 });
    m.status = "online"; m.current_job_id = null;
    p.updated_at = nowIso();
    let next: Stage | null = null;
    if (b.status === "failed") {
      if (j.stage !== "deliver") p.status = "failed";
      log(db, p, "error", `Etapa “${j.stage}” falhou: ${b.error_message ?? "sem detalhe"}`);
    } else {
      PROJECT_FROM_METRICS[j.stage]?.(p, b.metrics);
      log(db, p, "info", `Etapa “${j.stage}” ${b.status === "skipped" ? "pulada" : "concluída"}.`);
      if (j.stage === "deliver") {
        const d = db.deliveries.find((x) => x.id === (j.options["delivery_id"] as string));
        if (d && d.output_ids.every((id) => db.outputs.find((o) => o.id === id)?.storage_path)) p.status = "delivered";
      } else {
        next = nextStageAfter(db, p, j.stage);
        if (next) { enqueueJob(db, p, next); p.status = "running"; p.current_stage = next; }
        else { p.status = "done"; p.current_stage = j.stage; refreshReviewState(db, p.id); }
      }
    }
    return ok({ next_stage: next });
  });
}
