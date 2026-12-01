// Espelha as tabelas do Postgres (supabase/migrations). Nomes em inglês; textos da interface em pt-BR.
export type Plan = "basico" | "profissional" | "empresa" | "revenda";
export type Role = "owner" | "admin" | "operator" | "viewer";
export type LicenseStatus = "active" | "trial" | "demo" | "missing";
export type MachineStatus = "online" | "busy" | "offline";
export type ProjectStatus = "draft" | "queued" | "running" | "needs_review" | "done" | "failed" | "delivered";
export type JobStatus = "queued" | "running" | "done" | "failed" | "skipped";
export type Severity = "info" | "warning" | "danger";
export type Stage =
  | "photo_check" | "align" | "optimize" | "point_cloud" | "classify_ground" | "dtm"
  | "contours" | "dsm" | "orthomosaic" | "vegetation_index" | "export" | "deliver";

export interface Org {
  id: string; name: string; parent_org_id: string | null; plan: Plan;
  brand_name: string | null; brand_logo_url: string | null; brand_color: string | null; created_at: string;
}
export interface User { id: string; email: string; password_hash: string; full_name: string; created_at: string }
export interface Membership { org_id: string; user_id: string; role: Role; invited_email?: string }
export interface Machine {
  id: string; org_id: string; name: string; os: string | null; cpu: string | null; gpu: string | null; ram_gb: number | null;
  metashape_version: string | null; license_status: LicenseStatus; agent_version: string | null; status: MachineStatus;
  free_disk_gb: number | null; last_seen_at: string | null; agent_token_hash: string; revoked_at: string | null;
  current_job_id: string | null; created_at: string;
}
export interface Client { id: string; org_id: string; name: string; document: string | null; email: string | null; phone: string | null; notes: string | null; created_at: string }
export interface Profile {
  id: string; org_id: string | null; slug: string | null; name: string; terrain_type: string; description: string;
  params: Record<string, Record<string, unknown>>; skip_stages: Stage[]; is_default: boolean; version: number; created_at: string;
}
export interface Project {
  id: string; org_id: string; client_id: string | null; machine_id: string | null; profile_id: string | null; name: string;
  location_name: string | null; photos_count: number; local_path: string | null; area_ha: number | null; crs_epsg: number | null;
  gsd_cm: number | null; status: ProjectStatus; current_stage: Stage | null; paused: boolean; archived_at: string | null;
  created_by: string | null; created_at: string; updated_at: string;
}
export interface Job {
  id: string; org_id: string; project_id: string; machine_id: string | null; stage: Stage; status: JobStatus; progress: number;
  eta_seconds: number | null; started_at: string | null; finished_at: string | null; attempt: number; position: number;
  error_message: string | null; metrics: Record<string, unknown>; cancel_requested: boolean; options: Record<string, unknown>;
  created_at: string; last_progress_at?: number;
}
export interface Alert {
  id: string; org_id: string; project_id: string; job_id: string | null; code: string; severity: Severity; title: string;
  message: string; data: Record<string, unknown>; created_at: string; resolved_at: string | null; resolved_by: string | null;
}
export interface Output {
  id: string; org_id: string; project_id: string; type: string; filename: string; size_bytes: number | null; sha256: string | null;
  local_path: string | null; storage_path: string | null; machine_id: string | null; created_at: string;
}
export interface Delivery {
  id: string; org_id: string; project_id: string; token: string; expires_at: string; allow_download: boolean; message: string | null;
  output_ids: string[]; views: number; disabled_at: string | null; created_by: string | null; created_at: string;
}
export interface PairingCode { code: string; org_id: string; expires_at: string; used_at: string | null }
export interface Subscription { org_id: string; plan: Plan; machines_limit: number; status: string; current_period_end: string | null }
export interface AuditLog { id: string; org_id: string; user_id: string | null; action: string; entity: string | null; entity_id: string | null; data: Record<string, unknown>; created_at: string }
export interface LogLine { id: string; org_id: string; project_id: string; ts: string; level: "info" | "warning" | "error"; text: string }

export type LngLat = [number, number];
/** Mancha a pulverizar: o primeiro anel é o contorno; os demais são buracos. */
export interface Spot { rings: LngLat[][]; source: "auto" | "manual" }
export type Sensitivity = "baixa" | "media" | "alta";
/** Aplicação localizada em taxa fixa: um plano por projeto. */
export interface SprayPlan {
  project_id: string; org_id: string; boundary: LngLat[] | null; spots: Spot[]; rate_l_ha: number;
  sensitivity: Sensitivity; min_area_m2: number; margin_m: number; mapped_m2: number | null; updated_at: string;
}

export interface DB {
  organizations: Org[]; users: User[]; memberships: Membership[]; machines: Machine[]; clients: Client[];
  processing_profiles: Profile[]; projects: Project[]; jobs: Job[]; alerts: Alert[]; outputs: Output[];
  deliveries: Delivery[]; pairing_codes: PairingCode[]; subscriptions: Subscription[]; audit_log: AuditLog[]; logs: LogLine[];
  idempotency: Record<string, { status: number; data: unknown }>;
  seq: number;
}
