import { expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { handleAgent } from "@/lib/server/agent-api";
import * as store from "@/lib/server/store";
import { mutate, read } from "@/lib/server/db";

export function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "terraco-vitest-"));
  process.env.TERRACO_DATA_DIR = dir;
  process.env.TERRACO_SECRET = "segredo-de-teste";
  return dir;
}

export const ORIGIN = "http://panel.test";
let ip = 0;

export async function api(method: string, route: string, body: unknown, token?: string, extraHeaders: Record<string, string> = {}, clientKey = `ip-${ip++}`) {
  const headers: Record<string, string> = { ...extraHeaders };
  if (token) headers.authorization = `Bearer ${token}`;
  return handleAgent({ method, route, headers, body, origin: ORIGIN, clientKey });
}

/** Cria uma empresa, pareia uma máquina com licença ativa e devolve tudo o que os testes precisam. */
export async function setup(opts: { license?: "active" | "trial" | "demo" | "missing"; name?: string } = {}) {
  const { user, org } = store.signUp({ fullName: "Dono", orgName: opts.name ?? "Empresa", email: `${Math.random().toString(36).slice(2)}@t.com`, password: "senha-forte-1" });
  const { code } = store.createPairingCode(org.id, user.id);
  const paired = await api("POST", "/pair", { code, machine: { name: "PC-1", os: "Windows 11", agent_version: "0.1.0" } });
  expect(paired.status).toBe(200);
  const { machine_id, agent_token } = paired.data as { machine_id: string; agent_token: string };
  const hb = await api("POST", "/heartbeat", { status: "online", license_status: opts.license ?? "active", current_job_id: null, free_disk_gb: 400 }, agent_token);
  expect(hb.status).toBe(200);
  const profileId = (slug: string) => read((db) => db.processing_profiles.find((p) => p.slug === slug)!.id);
  return { user, org, machine_id, token: agent_token, profileId };
}

export function newProject(s: Awaited<ReturnType<typeof setup>>, slug = "topografia_plana", name = "Projeto") {
  return store.createProject(s.org.id, s.user.id, { name, profile_id: s.profileId(slug), machine_id: s.machine_id });
}

/** Roda uma etapa pela API como o agente faria; devolve a resposta do finish. */
export async function runStageViaApi(token: string, metrics: Record<string, unknown> = {}, status: "done" | "failed" | "skipped" = "done", extra: { alerts?: unknown[]; outputs?: unknown[]; error_message?: string } = {}) {
  const job = await api("GET", "/jobs/next", null, token);
  expect(job.status).toBe(200);
  const j = job.data as { id: string; stage: string };
  expect((await api("POST", `/jobs/${j.id}/start`, { stage: j.stage }, token)).status).toBe(200);
  if (extra.alerts) expect((await api("POST", `/jobs/${j.id}/alerts`, extra.alerts, token)).status).toBe(200);
  for (const o of extra.outputs ?? []) expect((await api("POST", `/jobs/${j.id}/outputs`, o, token)).status).toBe(200);
  const fin = await api("POST", `/jobs/${j.id}/finish`, { status, metrics, error_message: extra.error_message }, token);
  return { job: j, fin };
}

export { mutate, read, store };
