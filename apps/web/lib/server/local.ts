import "server-only";
import { randomUUID } from "node:crypto";
import { mutate, newId, nowIso, read } from "./db";
import type { Org, User } from "../types";

// Modo programa instalado (Aeromi para Windows): um só operador, sem login; os dados ficam neste computador.
// O programa liga o painel só em 127.0.0.1 e exige a chave AEROMI_KEY em cada pedido (ver middleware.ts).
export const localMode = () => process.env.AEROMI_LOCAL === "1";

const LOCAL_EMAIL = "operador@aeromi.local";

/** A conta única deste computador, criada na primeira abertura. */
export function localAccount(): { userId: string; orgId: string } {
  const find = () => read((db) => {
    const user = db.users.find((u) => u.email === LOCAL_EMAIL);
    const membership = user && db.memberships.find((m) => m.user_id === user.id);
    return user && membership ? { userId: user.id, orgId: membership.org_id } : null;
  });
  return find() ?? mutate((db) => {
    const user: User = { id: newId(), email: LOCAL_EMAIL, password_hash: `local:${randomUUID()}`, full_name: "Operador", created_at: nowIso() };
    const org: Org = { id: newId(), name: "Aeromi", parent_org_id: null, plan: "empresa", brand_name: null, brand_logo_url: null, brand_color: null, created_at: nowIso() };
    db.users.push(user);
    db.organizations.push(org);
    db.memberships.push({ org_id: org.id, user_id: user.id, role: "owner" });
    db.subscriptions.push({ org_id: org.id, plan: "empresa", machines_limit: 50, status: "active", current_period_end: new Date(Date.now() + 36500 * 864e5).toISOString() });
    return { userId: user.id, orgId: org.id };
  });
}

/** No programa instalado só existe esta máquina: um pareamento novo substitui o anterior. */
export function retireOtherMachines(orgId: string, keepId: string) {
  mutate((db) => {
    for (const m of db.machines) if (m.org_id === orgId && m.id !== keepId && !m.revoked_at) m.revoked_at = nowIso();
    for (const p of db.projects) if (p.org_id === orgId) p.machine_id = keepId;
    for (const j of db.jobs) if (j.org_id === orgId && (j.status === "queued" || j.status === "running")) Object.assign(j, { machine_id: keepId, status: "queued" });
  });
}

/** Situação para o programa: há processamento em andamento? (mantém o computador acordado e avisa ao fechar) */
export function localActivity(): { running: number } {
  const { orgId } = localAccount();
  return read((db) => ({ running: db.jobs.filter((j) => j.org_id === orgId && j.status === "running").length }));
}
