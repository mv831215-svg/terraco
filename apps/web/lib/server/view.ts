import "server-only";
import { read } from "./db";
import { machineStatus, visibleProfiles } from "./store";
import { localMode } from "./local";
import type { NPMachine, NPProfile } from "@/components/new-project";

/** Dados do modal "Novo projeto" (W4): clientes, perfis e máquinas da organização. */
export function newProjectData(orgId: string): { clients: { id: string; name: string }[]; profiles: NPProfile[]; machines: NPMachine[]; local: boolean } {
  return read((db) => ({
    local: localMode(),
    clients: db.clients.filter((c) => c.org_id === orgId).map((c) => ({ id: c.id, name: c.name })),
    profiles: visibleProfiles(orgId).map((p) => ({ id: p.id, name: p.name, terrain: p.terrain_type, delivers: p.description.replace(/ \(validado:.*\)$/, ""), system: p.org_id === null })),
    machines: db.machines.filter((m) => m.org_id === orgId && !m.revoked_at).map((m) => ({ id: m.id, name: m.name, status: machineStatus(m), license: m.license_status, gpu: m.gpu })),
  }));
}
