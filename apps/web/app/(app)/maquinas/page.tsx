import { headers } from "next/headers";
import { renameMachineAction, revokeMachineAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Live } from "@/components/live";
import { PairingPanel } from "@/components/pairing";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { machineStatus } from "@/lib/server/store";
import { ago, gb, num } from "@/lib/format";
import { LICENSE, MACHINE_STATUS } from "@/lib/stages";

export const metadata = { title: "Máquinas · Terraço" };
const LATEST_AGENT = "0.1.0";

export default async function MachinesPage() {
  const s = await requireSession();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  const { machines, sub } = read((db) => ({ machines: db.machines.filter((m) => m.org_id === s.org.id && !m.revoked_at), sub: db.subscriptions.find((x) => x.org_id === s.org.id) }));
  const admin = s.role === "owner" || s.role === "admin";
  return (
    <>
      <Live active />
      <PageHeader title="Máquinas" subtitle={`${machines.length} de ${sub?.machines_limit ?? "—"} máquina(s) no plano.`} actions={admin ? <PairingPanel origin={origin} /> : undefined} />
      {machines.length === 0 ? <EmptyState title="Nenhuma máquina conectada">Clique em “Conectar máquina”, instale o agente no computador com o Agisoft Metashape e digite o código de 6 dígitos.</EmptyState> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {machines.map((m) => {
            const st = MACHINE_STATUS[machineStatus(m)];
            const lic = LICENSE[m.license_status];
            const alerts: { sev: "warning" | "danger"; title: string; text: string }[] = [];
            if (m.license_status === "trial") alerts.push({ sev: "warning", title: "Licença de avaliação", text: "Confira os dias restantes: com menos de 7 dias o Terraço avisa em cada projeto." });
            if (m.free_disk_gb != null && m.free_disk_gb < 50) alerts.push({ sev: "warning", title: "Pouco espaço em disco", text: `Pouco espaço em disco: ${num(m.free_disk_gb)} GB livres.` });
            if (m.agent_version && m.agent_version !== LATEST_AGENT) alerts.push({ sev: "warning", title: "Agente desatualizado", text: `Versão ${m.agent_version}; a atual é ${LATEST_AGENT}.` });
            return (
              <Card key={m.id} className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2"><h2 className="text-lg font-semibold">{m.name}</h2><Pill tone={st.tone} icon={st.icon}>{st.label}</Pill></div>
                <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-sm">
                  <dt className="text-text-muted">GPU</dt><dd>{m.gpu ?? "sem GPU dedicada"}</dd>
                  <dt className="text-text-muted">RAM</dt><dd className="num">{gb(m.ram_gb)}</dd>
                  <dt className="text-text-muted">Metashape</dt><dd className="num">{m.metashape_version ?? "não encontrado"}</dd>
                  <dt className="text-text-muted">Licença</dt><dd><Pill tone={lic.tone} icon={lic.icon}>{lic.label}</Pill></dd>
                  <dt className="text-text-muted">Agente</dt><dd className="num">{m.agent_version ?? "—"}</dd>
                  <dt className="text-text-muted">Disco livre</dt><dd className="num">{gb(m.free_disk_gb)}</dd>
                  <dt className="text-text-muted">Último contato</dt><dd>{ago(m.last_seen_at)}</dd>
                </dl>
                {m.license_status === "demo" && <Notice severity="danger" title="Modo demonstração">O Agisoft não salva nem exporta. Ative a licença.</Notice>}
                {alerts.map((a) => <Notice key={a.title} severity={a.sev} title={a.title}>{a.text}</Notice>)}
                {admin && (
                  <div className="flex flex-col gap-2 border-t border-border pt-3">
                    <ActionForm action={renameMachineAction.bind(null, m.id)} className="flex items-end gap-2">
                      <label className="flex flex-1 flex-col gap-1 text-sm font-medium">Renomear<Input name="name" defaultValue={m.name} /></label>
                      <Button type="submit" variant="secondary">Salvar</Button>
                    </ActionForm>
                    <form action={revokeMachineAction.bind(null, m.id)} className="flex items-center gap-2">
                      <label className="flex items-center gap-2 text-xs text-text-secondary"><input type="checkbox" required className="h-4 w-4 accent-brand" />Confirmo: a máquina perde o acesso</label>
                      <Button type="submit" variant="danger" size="sm">Revogar acesso</Button>
                    </form>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
