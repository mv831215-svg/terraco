import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { mutate, newId, nowIso, read } from "./db";
import { hashPassword, verifyPassword } from "./auth";
import { STAGE_ORDER } from "../stages";
import type {
  Alert, Client, DB, Delivery, Job, LicenseStatus, Machine, Org, Output, Profile, Project, ProjectStatus, Role, Severity, Stage, User,
} from "../types";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export class DomainError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// --------------------------------------------------------------------------------------------
// Conta e organização
export function signUp(input: { fullName: string; orgName: string; email: string; password: string }): { user: User; org: Org } {
  const email = input.email.trim().toLowerCase();
  if (!input.fullName.trim() || !input.orgName.trim()) throw new DomainError("Informe seu nome e o nome da empresa.");
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new DomainError("Informe um e-mail válido.");
  if (input.password.length < 8) throw new DomainError("A senha precisa ter pelo menos 8 caracteres.");
  return mutate((db) => {
    if (db.users.some((u) => u.email === email)) throw new DomainError("Já existe uma conta com este e-mail.");
    const user: User = { id: newId(), email, password_hash: hashPassword(input.password), full_name: input.fullName.trim(), created_at: nowIso() };
    const org: Org = { id: newId(), name: input.orgName.trim(), parent_org_id: null, plan: "basico", brand_name: null, brand_logo_url: null, brand_color: null, created_at: nowIso() };
    db.users.push(user);
    db.organizations.push(org);
    db.memberships.push({ org_id: org.id, user_id: user.id, role: "owner" });
    db.subscriptions.push({ org_id: org.id, plan: "basico", machines_limit: 1, status: "trialing", current_period_end: new Date(Date.now() + 14 * 864e5).toISOString() });
    audit(db, org.id, user.id, "org.create", "organization", org.id);
    return { user, org };
  });
}

export function signIn(emailRaw: string, password: string): { user: User; org: Org } | null {
  const email = emailRaw.trim().toLowerCase();
  return read((db) => {
    const user = db.users.find((u) => u.email === email);
    if (!user || !verifyPassword(password, user.password_hash)) return null;
    const m = db.memberships.find((x) => x.user_id === user.id);
    const org = m && db.organizations.find((o) => o.id === m.org_id);
    return org ? { user, org } : null;
  });
}

export function audit(db: DB, orgId: string, userId: string | null, action: string, entity: string | null = null, entityId: string | null = null, data: Record<string, unknown> = {}) {
  db.audit_log.push({ id: newId(), org_id: orgId, user_id: userId, action, entity, entity_id: entityId, data, created_at: nowIso() });
}

export function updateOrg(orgId: string, userId: string, patch: Partial<Pick<Org, "name" | "brand_name" | "brand_color" | "brand_logo_url">>) {
  mutate((db) => {
    const o = db.organizations.find((x) => x.id === orgId);
    if (!o) throw new DomainError("Organização não encontrada.", 404);
    if (patch.brand_color != null && patch.brand_color !== "" && !/^#[0-9a-f]{6}$/i.test(patch.brand_color)) throw new DomainError("Use uma cor no formato #RRGGBB.");
    Object.assign(o, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined).map(([k, v]) => [k, v === "" ? null : v])));
    audit(db, orgId, userId, "org.update", "organization", orgId, patch as Record<string, unknown>);
  });
}

export function listMembers(orgId: string) {
  return read((db) => db.memberships.filter((m) => m.org_id === orgId).map((m) => ({ ...m, user: db.users.find((u) => u.id === m.user_id) ?? null })));
}
export function inviteMember(orgId: string, userId: string, email: string, role: Role) {
  mutate((db) => {
    const e = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(e)) throw new DomainError("Informe um e-mail válido.");
    const u = db.users.find((x) => x.email === e);
    if (u && db.memberships.some((m) => m.org_id === orgId && m.user_id === u.id)) throw new DomainError("Essa pessoa já está na equipe.");
    if (u) db.memberships.push({ org_id: orgId, user_id: u.id, role });
    else db.memberships.push({ org_id: orgId, user_id: `convite:${e}`, role, invited_email: e });
    audit(db, orgId, userId, "member.invite", "membership", e, { role });
  });
}

// --------------------------------------------------------------------------------------------
// Máquinas e pareamento
export function createPairingCode(orgId: string, userId: string): { code: string; expires_at: string } {
  return mutate((db) => {
    const t = Date.now();
    db.pairing_codes = db.pairing_codes.filter((c) => !c.used_at && new Date(c.expires_at).getTime() > t);
    let code = "";
    do { code = String(randomInt(0, 1_000_000)).padStart(6, "0"); } while (db.pairing_codes.some((c) => c.code === code));
    const expires_at = new Date(t + 10 * 60_000).toISOString();
    db.pairing_codes.push({ code, org_id: orgId, expires_at, used_at: null });
    audit(db, orgId, userId, "machine.pairing_code", "pairing_code", null);
    return { code, expires_at };
  });
}

export interface MachineInfo { name?: string; os?: string; cpu?: string; gpu?: string | null; ram_gb?: number | null; metashape_version?: string | null; agent_version?: string }

export function pairMachine(code: string, info: MachineInfo): { machine_id: string; agent_token: string; org: Org } {
  return mutate((db) => {
    const pc = db.pairing_codes.find((c) => c.code === code && !c.used_at);
    if (!pc || new Date(pc.expires_at).getTime() < Date.now()) throw new DomainError("Código inválido ou vencido. Gere um novo no painel.");
    const org = db.organizations.find((o) => o.id === pc.org_id)!;
    const sub = db.subscriptions.find((s) => s.org_id === org.id);
    const active = db.machines.filter((m) => m.org_id === org.id && !m.revoked_at).length;
    if (sub && active >= sub.machines_limit) throw new DomainError(`O plano permite ${sub.machines_limit} máquina(s). Revogue uma máquina ou mude de plano.`, 402);
    pc.used_at = nowIso();
    const token = randomBytes(32).toString("hex");
    const m: Machine = {
      id: newId(), org_id: org.id, name: info.name || "Máquina", os: info.os ?? null, cpu: info.cpu ?? null, gpu: info.gpu ?? null, ram_gb: info.ram_gb ?? null,
      metashape_version: info.metashape_version ?? null, license_status: "missing", agent_version: info.agent_version ?? null, status: "online",
      free_disk_gb: null, last_seen_at: nowIso(), agent_token_hash: sha256(token), revoked_at: null, current_job_id: null, created_at: nowIso(),
    };
    db.machines.push(m);
    audit(db, org.id, null, "machine.pair", "machine", m.id);
    return { machine_id: m.id, agent_token: token, org };
  });
}

export function machineByToken(token: string): Machine | null {
  if (!token) return null;
  const h = sha256(token);
  return read((db) => db.machines.find((m) => m.agent_token_hash === h && !m.revoked_at) ?? null);
}

export function renameMachine(orgId: string, id: string, name: string) {
  mutate((db) => {
    const m = db.machines.find((x) => x.id === id && x.org_id === orgId);
    if (!m) throw new DomainError("Máquina não encontrada.", 404);
    if (!name.trim()) throw new DomainError("Informe um nome para a máquina.");
    m.name = name.trim();
  });
}
export function revokeMachine(orgId: string, userId: string, id: string) {
  mutate((db) => {
    const m = db.machines.find((x) => x.id === id && x.org_id === orgId);
    if (!m) throw new DomainError("Máquina não encontrada.", 404);
    m.revoked_at = nowIso();
    m.status = "offline";
    audit(db, orgId, userId, "machine.revoke", "machine", id);
  });
}

/** Online só se bateu o coração nos últimos 90 s (3 batimentos de 30 s). */
export function machineStatus(m: Machine, now = Date.now()): Machine["status"] {
  if (m.revoked_at || !m.last_seen_at) return "offline";
  if (now - new Date(m.last_seen_at).getTime() > 90_000) return "offline";
  return m.status === "busy" ? "busy" : "online";
}

// --------------------------------------------------------------------------------------------
// Clientes
export function createClient(orgId: string, input: { name: string; document?: string; email?: string; phone?: string; notes?: string }): Client {
  if (!input.name.trim()) throw new DomainError("Informe o nome do cliente.");
  return mutate((db) => {
    const c: Client = { id: newId(), org_id: orgId, name: input.name.trim(), document: input.document?.trim() || null, email: input.email?.trim() || null, phone: input.phone?.trim() || null, notes: input.notes?.trim() || null, created_at: nowIso() };
    db.clients.push(c);
    return c;
  });
}

// --------------------------------------------------------------------------------------------
// Perfis
export function systemProfile(db: DB, slug: string): Profile | undefined {
  return db.processing_profiles.find((p) => p.org_id === null && p.slug === slug);
}

export function duplicateProfile(orgId: string, userId: string, profileId: string, name?: string): Profile {
  return mutate((db) => {
    const src = db.processing_profiles.find((p) => p.id === profileId && (p.org_id === null || p.org_id === orgId));
    if (!src) throw new DomainError("Perfil não encontrado.", 404);
    const base = name?.trim() || `${src.name} (cópia)`;
    let n = base, i = 2;
    while (db.processing_profiles.some((p) => p.org_id === orgId && p.name === n)) n = `${base} ${i++}`;
    const copy: Profile = { ...structuredClone(src), id: newId(), org_id: orgId, slug: null, name: n, is_default: false, version: 1, created_at: nowIso() };
    db.processing_profiles.push(copy);
    audit(db, orgId, userId, "profile.duplicate", "processing_profile", copy.id, { from: src.id });
    return copy;
  });
}

/** Salvar cria uma nova versão (o histórico fica); os projetos novos usam a mais recente. */
export function saveProfileVersion(orgId: string, userId: string, profileId: string, params: Profile["params"]): Profile {
  return mutate((db) => {
    const cur = db.processing_profiles.find((p) => p.id === profileId && p.org_id === orgId);
    if (!cur) throw new DomainError("Perfis do sistema não são editáveis. Duplique para editar.", 403);
    const latest = Math.max(...db.processing_profiles.filter((p) => p.org_id === orgId && p.name === cur.name).map((p) => p.version));
    const next: Profile = { ...structuredClone(cur), id: newId(), params, version: latest + 1, created_at: nowIso() };
    db.processing_profiles.push(next);
    audit(db, orgId, userId, "profile.save", "processing_profile", next.id, { version: next.version });
    return next;
  });
}

export function visibleProfiles(orgId: string): Profile[] {
  return read((db) => {
    const all = db.processing_profiles.filter((p) => p.org_id === null || p.org_id === orgId);
    // só a versão mais recente de cada nome entre os da empresa
    return all.filter((p) => p.org_id === null || p.version === Math.max(...all.filter((q) => q.org_id === orgId && q.name === p.name).map((q) => q.version)));
  });
}

// --------------------------------------------------------------------------------------------
// Projetos e jobs
export function enqueueJob(db: DB, project: Project, stage: Stage, opts: { attempt?: number; options?: Record<string, unknown> } = {}): Job {
  const position = db.jobs.reduce((m, j) => Math.max(m, j.position), 0) + 1;
  const job: Job = {
    id: newId(), org_id: project.org_id, project_id: project.id, machine_id: project.machine_id, stage, status: "queued", progress: 0, eta_seconds: null,
    started_at: null, finished_at: null, attempt: opts.attempt ?? 1, position, error_message: null, metrics: {}, cancel_requested: false,
    options: opts.options ?? {}, created_at: nowIso(),
  };
  db.jobs.push(job);
  return job;
}

export interface NewProject { name: string; client_id?: string | null; new_client_name?: string; location_name?: string; profile_id: string; machine_id: string }

export function createProject(orgId: string, userId: string, input: NewProject): Project {
  if (!input.name.trim()) throw new DomainError("Informe o nome do projeto.");
  return mutate((db) => {
    const machine = db.machines.find((m) => m.id === input.machine_id && m.org_id === orgId && !m.revoked_at);
    if (!machine) throw new DomainError("Escolha uma máquina conectada para processar.");
    if (machine.license_status === "missing" || machine.license_status === "demo") {
      throw new DomainError("A licença do Agisoft desta máquina está ausente ou em modo demonstração. Ative a licença antes de criar o projeto.");
    }
    const profile = db.processing_profiles.find((p) => p.id === input.profile_id && (p.org_id === null || p.org_id === orgId));
    if (!profile) throw new DomainError("Escolha um perfil de processamento.");
    let client_id = input.client_id || null;
    if (!client_id && input.new_client_name?.trim()) client_id = createClientIn(db, orgId, input.new_client_name).id;
    if (client_id && !db.clients.some((c) => c.id === client_id && c.org_id === orgId)) throw new DomainError("Cliente não encontrado.");
    const p: Project = {
      id: newId(), org_id: orgId, client_id, machine_id: machine.id, profile_id: profile.id, name: input.name.trim(), location_name: input.location_name?.trim() || null,
      photos_count: 0, local_path: null, area_ha: null, crs_epsg: null, gsd_cm: null, status: "draft", current_stage: null, paused: false, archived_at: null,
      created_by: userId, created_at: nowIso(), updated_at: nowIso(),
    };
    db.projects.push(p);
    enqueueJob(db, p, "photo_check");
    log(db, p, "info", `Projeto criado. A máquina ${machine.name} vai pedir a pasta das fotos.`);
    return p;
  });
}
function createClientIn(db: DB, orgId: string, name: string): Client {
  const c: Client = { id: newId(), org_id: orgId, name: name.trim(), document: null, email: null, phone: null, notes: null, created_at: nowIso() };
  db.clients.push(c);
  return c;
}

export function log(db: DB, p: Pick<Project, "id" | "org_id">, level: "info" | "warning" | "error", text: string) {
  db.logs.push({ id: newId(), org_id: p.org_id, project_id: p.id, ts: nowIso(), level, text });
}

export const projectStageSkips = (db: DB, p: Project): Stage[] => db.processing_profiles.find((x) => x.id === p.profile_id)?.skip_stages ?? [];

export function nextStageAfter(db: DB, p: Project, stage: Stage): Stage | null {
  const skips = projectStageSkips(db, p);
  for (const s of STAGE_ORDER.slice(STAGE_ORDER.indexOf(stage) + 1)) if (!skips.includes(s)) return s;
  return null;
}

export function duplicateProject(orgId: string, userId: string, id: string): Project {
  return mutate((db) => {
    const src = db.projects.find((p) => p.id === id && p.org_id === orgId);
    if (!src) throw new DomainError("Projeto não encontrado.", 404);
    const copy: Project = { ...src, id: newId(), name: `${src.name} (cópia)`, status: "draft", current_stage: null, photos_count: 0, local_path: null, area_ha: null, gsd_cm: null, crs_epsg: null, created_by: userId, created_at: nowIso(), updated_at: nowIso() };
    db.projects.push(copy);
    enqueueJob(db, copy, "photo_check");
    log(db, copy, "info", `Configuração duplicada de “${src.name}”.`);
    return copy;
  });
}

export function archiveProject(orgId: string, id: string) {
  mutate((db) => {
    const p = db.projects.find((x) => x.id === id && x.org_id === orgId);
    if (!p) throw new DomainError("Projeto não encontrado.", 404);
    p.archived_at = nowIso();
    db.jobs.filter((j) => j.project_id === id && j.status === "queued").forEach((j) => { j.status = "skipped"; });
  });
}

export function setPaused(orgId: string, id: string, paused: boolean) {
  mutate((db) => {
    const p = db.projects.find((x) => x.id === id && x.org_id === orgId);
    if (!p) throw new DomainError("Projeto não encontrado.", 404);
    p.paused = paused;
    log(db, p, "info", paused ? "Projeto pausado: as próximas etapas esperam." : "Projeto retomado.");
  });
}

/** "Reprocessar a partir de uma etapa" / "Tentar de novo" / "Trocar perfil". */
export function reprocessFrom(orgId: string, userId: string, projectId: string, stage: Stage, opts: { profileId?: string } = {}) {
  mutate((db) => {
    const p = db.projects.find((x) => x.id === projectId && x.org_id === orgId);
    if (!p) throw new DomainError("Projeto não encontrado.", 404);
    if (db.jobs.some((j) => j.project_id === p.id && j.status === "running")) throw new DomainError("Há uma etapa em andamento. Cancele ou espere terminar.");
    if (opts.profileId) {
      if (!db.processing_profiles.some((x) => x.id === opts.profileId && (x.org_id === null || x.org_id === orgId))) throw new DomainError("Perfil não encontrado.");
      p.profile_id = opts.profileId;
    }
    db.jobs.filter((j) => j.project_id === p.id && j.status === "queued").forEach((j) => { j.status = "skipped"; });
    const prev = db.jobs.filter((j) => j.project_id === p.id && j.stage === stage).reduce((m, j) => Math.max(m, j.attempt), 0);
    enqueueJob(db, p, stage, { attempt: prev + 1, options: { reprocess: true } });
    p.status = "queued"; p.current_stage = stage; p.updated_at = nowIso();
    log(db, p, "info", `Reprocessando a partir de “${stage}”.`);
    audit(db, orgId, userId, "project.reprocess", "project", p.id, { stage });
  });
}

/** Programa instalado: gera só o mapa em alta resolução de um projeto já exportado. */
export function requestMap(orgId: string, userId: string, projectId: string) {
  mutate((db) => {
    const p = db.projects.find((x) => x.id === projectId && x.org_id === orgId);
    if (!p) throw new DomainError("Projeto não encontrado.", 404);
    if (db.jobs.some((j) => j.project_id === p.id && (j.status === "running" || j.status === "queued"))) throw new DomainError("Há uma etapa em andamento. Espere terminar.");
    const prev = db.jobs.filter((j) => j.project_id === p.id && j.stage === "export").reduce((m, j) => Math.max(m, j.attempt), 0);
    enqueueJob(db, p, "export", { attempt: prev + 1, options: { only_map: true } });
    p.status = "queued"; p.current_stage = "export"; p.updated_at = nowIso();
    log(db, p, "info", "Gerando o mapa em alta resolução.");
    audit(db, orgId, userId, "project.map", "project", p.id);
  });
}

export function cancelJob(orgId: string, jobId: string) {
  mutate((db) => {
    const j = db.jobs.find((x) => x.id === jobId && x.org_id === orgId);
    if (!j) throw new DomainError("Etapa não encontrada.", 404);
    if (j.status === "running") { j.cancel_requested = true; return; }
    if (j.status === "queued") { j.status = "failed"; j.error_message = "Cancelado pelo operador."; }
    const p = db.projects.find((x) => x.id === j.project_id);
    if (p && !db.jobs.some((x) => x.project_id === p.id && ["queued", "running"].includes(x.status))) p.status = "failed";
  });
}

export function moveJob(orgId: string, jobId: string, direction: -1 | 1) {
  mutate((db) => {
    const j = db.jobs.find((x) => x.id === jobId && x.org_id === orgId && x.status === "queued");
    if (!j) return;
    const q = db.jobs.filter((x) => x.org_id === orgId && x.status === "queued" && x.machine_id === j.machine_id).sort((a, b) => a.position - b.position);
    const i = q.findIndex((x) => x.id === j.id);
    const o = q[i + direction];
    if (!o) return;
    [j.position, o.position] = [o.position, j.position];
  });
}

export function resolveAlert(orgId: string, userId: string, alertId: string) {
  mutate((db) => {
    const a = db.alerts.find((x) => x.id === alertId && x.org_id === orgId);
    if (!a) throw new DomainError("Alerta não encontrado.", 404);
    a.resolved_at = nowIso(); a.resolved_by = userId;
    refreshReviewState(db, a.project_id);
  });
}

/** Terminou o pipeline: com alertas de conferência em aberto o projeto fica em "Conferir". */
export function refreshReviewState(db: DB, projectId: string) {
  const p = db.projects.find((x) => x.id === projectId);
  if (!p || !["done", "needs_review"].includes(p.status)) return;
  const open = db.alerts.some((a) => a.project_id === projectId && !a.resolved_at && (a.severity === "warning" || a.severity === "danger"));
  p.status = open ? "needs_review" : "done";
  p.updated_at = nowIso();
}

// --------------------------------------------------------------------------------------------
// Entregas
export function createDelivery(orgId: string, userId: string, input: { project_id: string; output_ids: string[]; days: number; allow_download: boolean; message?: string }): Delivery {
  return mutate((db) => {
    const p = db.projects.find((x) => x.id === input.project_id && x.org_id === orgId);
    if (!p) throw new DomainError("Projeto não encontrado.", 404);
    const open = db.alerts.filter((a) => a.project_id === p.id && !a.resolved_at && (a.severity === "warning" || a.severity === "danger"));
    if (open.length) throw new DomainError(`Resolva os ${open.length} alerta(s) em aberto antes de entregar.`);
    const outs = db.outputs.filter((o) => o.project_id === p.id && input.output_ids.includes(o.id));
    if (!outs.length) throw new DomainError("Escolha pelo menos um arquivo para entregar.");
    if (input.days < 1 || input.days > 365) throw new DomainError("A validade do link deve ficar entre 1 e 365 dias.");
    const d: Delivery = {
      id: newId(), org_id: orgId, project_id: p.id, token: randomBytes(32).toString("hex"),
      expires_at: new Date(Date.now() + input.days * 864e5).toISOString(), allow_download: input.allow_download, message: input.message?.trim() || null,
      output_ids: outs.map((o) => o.id), views: 0, disabled_at: null, created_by: userId, created_at: nowIso(),
    };
    db.deliveries.push(d);
    // Arquivos grandes só sobem agora: a máquina do operador recebe um job de entrega.
    const pending = outs.filter((o) => !o.storage_path);
    if (pending.length) {
      enqueueJob(db, p, "deliver", { options: { delivery_id: d.id, outputs: pending.map((o) => ({ id: o.id, type: o.type, filename: o.filename, local_path: o.local_path })) } });
      log(db, p, "info", `Entrega criada. A máquina vai enviar ${pending.length} arquivo(s) à nuvem.`);
    } else {
      p.status = "delivered";
      log(db, p, "info", "Entrega criada.");
    }
    audit(db, orgId, userId, "delivery.create", "delivery", d.id);
    return d;
  });
}

export function disableDelivery(orgId: string, id: string) {
  mutate((db) => {
    const d = db.deliveries.find((x) => x.id === id && x.org_id === orgId);
    if (!d) throw new DomainError("Entrega não encontrada.", 404);
    d.disabled_at = nowIso();
  });
}

export type DeliveryState = "ok" | "expired" | "disabled" | "missing";
export function deliveryState(d: Delivery | undefined | null, now = Date.now()): DeliveryState {
  if (!d) return "missing";
  if (d.disabled_at) return "disabled";
  if (new Date(d.expires_at).getTime() < now) return "expired";
  return "ok";
}

/** Lê a entrega pelo token do portal (público) e conta a visualização. */
export function openDelivery(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return { state: "missing" as DeliveryState };
  return mutate((db) => {
    const d = db.deliveries.find((x) => x.token === token);
    const state = deliveryState(d);
    const org = d && db.organizations.find((o) => o.id === d.org_id);
    if (!d || !org) return { state: "missing" as DeliveryState };
    if (state !== "ok") return { state, org };
    d.views += 1;
    const project = db.projects.find((p) => p.id === d.project_id)!;
    const outputs = db.outputs.filter((o) => d.output_ids.includes(o.id));
    const map = db.outputs.filter((o) => o.project_id === project.id && ["contours_geojson", "preview_png"].includes(o.type) && o.storage_path);
    const client = db.clients.find((c) => c.id === project.client_id) ?? null;
    return { state, org, delivery: d, project, outputs, mapOutputs: map, client };
  });
}

// --------------------------------------------------------------------------------------------
// Visão geral
export function overview(orgId: string) {
  return read((db) => {
    const projects = db.projects.filter((p) => p.org_id === orgId && !p.archived_at);
    const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
    const inMonth = (iso: string) => new Date(iso).getTime() >= monthStart.getTime();
    const running = projects.filter((p) => p.status === "running" || p.status === "queued" || p.status === "draft");
    return {
      running,
      metrics: {
        processing: running.length,
        review: projects.filter((p) => p.status === "needs_review").length,
        delivered: db.deliveries.filter((d) => d.org_id === orgId && inMonth(d.created_at)).length,
        hectares: projects.filter((p) => ["done", "delivered", "needs_review"].includes(p.status) && inMonth(p.updated_at)).reduce((s, p) => s + (p.area_ha ?? 0), 0),
      },
      machines: db.machines.filter((m) => m.org_id === orgId && !m.revoked_at),
      openAlerts: db.alerts.filter((a) => a.org_id === orgId && !a.resolved_at),
      jobs: db.jobs.filter((j) => j.org_id === orgId),
    };
  });
}

export type { LicenseStatus, ProjectStatus, Severity, Output, Alert };

/** "Enviar à nuvem" (aba Arquivos): a máquina sobe só este arquivo, sem criar link de entrega. */
export function requestUpload(orgId: string, projectId: string, outputId: string) {
  mutate((db) => {
    const p = db.projects.find((x) => x.id === projectId && x.org_id === orgId);
    const o = db.outputs.find((x) => x.id === outputId && x.project_id === projectId);
    if (!p || !o) throw new DomainError("Arquivo não encontrado.", 404);
    if (o.storage_path) throw new DomainError("Este arquivo já está na nuvem.");
    if (!o.local_path) throw new DomainError("A máquina não informou onde está este arquivo.");
    enqueueJob(db, p, "deliver", { options: { outputs: [{ id: o.id, type: o.type, filename: o.filename, local_path: o.local_path }] } });
    log(db, p, "info", `Pedido de envio de ${o.filename} à nuvem.`);
  });
}

// --------------------------------------------------------------------------------------------
// Plano e revenda
export function setPlanDemo(orgId: string, userId: string, plan: Org["plan"]) {
  mutate((db) => {
    const o = db.organizations.find((x) => x.id === orgId);
    const sub = db.subscriptions.find((x) => x.org_id === orgId);
    if (!o || !sub) throw new DomainError("Organização não encontrada.", 404);
    o.plan = plan; sub.plan = plan;
    sub.machines_limit = { basico: 1, profissional: 2, empresa: 3, revenda: 10 }[plan];
    audit(db, orgId, userId, "plan.change", "subscription", orgId, { plan });
  });
}

export function resellerChildren(orgId: string) {
  return read((db) => db.organizations.filter((o) => o.parent_org_id === orgId).map((o) => {
    const sub = db.subscriptions.find((s) => s.org_id === o.id);
    return { org: o, sub, machinesActive: db.machines.filter((m) => m.org_id === o.id && !m.revoked_at).length };
  }));
}

export function resellerCreateChild(parentId: string, userId: string, name: string, machinesLimit: number): Org {
  return mutate((db) => {
    const parent = db.organizations.find((o) => o.id === parentId);
    if (!parent || parent.plan !== "revenda") throw new DomainError("Só o plano Revenda cria organizações-cliente.", 403);
    if (!name.trim()) throw new DomainError("Informe o nome da organização.");
    const o: Org = { id: newId(), name: name.trim(), parent_org_id: parentId, plan: "empresa", brand_name: null, brand_logo_url: null, brand_color: null, created_at: nowIso() };
    db.organizations.push(o);
    db.subscriptions.push({ org_id: o.id, plan: "empresa", machines_limit: Math.max(0, machinesLimit), status: "trialing", current_period_end: null });
    audit(db, parentId, userId, "reseller.child_create", "organization", o.id, { name });
    return o;
  });
}

/** "Entrar como suporte": registra o acesso nas duas organizações (audit_log) antes de trocar a sessão. */
export function logSupportAccess(parentId: string, userId: string, childId: string, reason: string) {
  mutate((db) => {
    const child = db.organizations.find((o) => o.id === childId && o.parent_org_id === parentId);
    if (!child) throw new DomainError("Organização-cliente não encontrada.", 404);
    audit(db, childId, userId, "support.access", "organization", childId, { reason, by_org: parentId });
    audit(db, parentId, userId, "support.access", "organization", childId, { reason });
    if (!db.memberships.some((m) => m.org_id === childId && m.user_id === userId)) db.memberships.push({ org_id: childId, user_id: userId, role: "admin" });
  });
}
