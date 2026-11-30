import "server-only";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { DB, Profile } from "../types";
import systemProfiles from "../data/system-profiles.json";

// Modo demonstração: as mesmas tabelas do Postgres, num arquivo JSON (TERRACO_DATA_DIR/db.json).
// Trocar por Supabase é mecânico: cada função de lib/server/store.ts vira uma consulta à tabela de mesmo nome.

export const dataDir = () => path.resolve(process.env.TERRACO_DATA_DIR ?? path.join(process.cwd(), ".data"));
const file = () => path.join(dataDir(), "db.json");

export const newId = () => randomUUID();
export const nowIso = () => new Date().toISOString();

function emptyDb(): DB {
  return {
    organizations: [], users: [], memberships: [], machines: [], clients: [], processing_profiles: [], projects: [], jobs: [],
    alerts: [], outputs: [], deliveries: [], pairing_codes: [], subscriptions: [], audit_log: [], logs: [], idempotency: {}, seq: 0,
  };
}

function seedSystemProfiles(db: DB) {
  if (db.processing_profiles.some((p) => p.org_id === null)) return;
  for (const raw of systemProfiles as Array<Record<string, unknown>>) {
    db.processing_profiles.push({
      id: newId(), org_id: null, slug: raw.id as string, name: raw.nome as string, terrain_type: raw.terreno as string,
      description: `${raw.entrega as string}${raw.validado ? ` (validado: ${raw.validado as string})` : ""}`,
      params: raw.params as Profile["params"], skip_stages: (raw.pular as Profile["skip_stages"]) ?? [],
      is_default: Boolean(raw.is_default), version: 1, created_at: nowIso(),
    });
  }
}

export function load(): DB {
  let db: DB;
  try {
    db = { ...emptyDb(), ...(JSON.parse(fs.readFileSync(file(), "utf8")) as Partial<DB>) };
  } catch {
    db = emptyDb();
  }
  seedSystemProfiles(db);
  return db;
}

function save(db: DB) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = file() + `.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, file()); // escrita atômica
}

/** Leitura: carrega o banco e devolve o que a função extrair. */
export function read<T>(fn: (db: DB) => T): T {
  return fn(load());
}

/** Escrita: tudo dentro da função é síncrono, então é uma transação. */
export function mutate<T>(fn: (db: DB) => T): T {
  const db = load();
  const out = fn(db);
  save(db);
  return out;
}

export function resetDb() {
  try { fs.rmSync(file()); } catch { /* nada a apagar */ }
}
