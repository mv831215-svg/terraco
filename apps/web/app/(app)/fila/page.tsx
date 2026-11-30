import Link from "next/link";
import { cancelJobAction, moveJobAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { Live } from "@/components/live";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { StatusPill, Pill } from "@/components/ui/pill";
import { ProgressBar } from "@/components/ui/progress";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { machineStatus } from "@/lib/server/store";
import { JOB_STATUS, MACHINE_STATUS, STAGE_LABEL } from "@/lib/stages";

export const metadata = { title: "Fila · Terraço" };

export default async function QueuePage() {
  const s = await requireSession();
  const d = read((db) => {
    const machines = db.machines.filter((m) => m.org_id === s.org.id && !m.revoked_at);
    const jobs = db.jobs.filter((j) => j.org_id === s.org.id && (j.status === "queued" || j.status === "running")).sort((a, b) => Number(b.status === "running") - Number(a.status === "running") || a.position - b.position);
    return { machines, jobs, projects: db.projects.filter((p) => p.org_id === s.org.id) };
  });
  const cols = [...d.machines.map((m) => ({ id: m.id as string | null, name: m.name, m })), ...(d.jobs.some((j) => !j.machine_id) ? [{ id: null, name: "Qualquer máquina", m: null }] : [])];
  return (
    <>
      <Live active={d.jobs.length > 0} />
      <PageHeader title="Fila" subtitle="Uma coluna por máquina, na ordem em que as etapas rodam." />
      {d.jobs.length === 0 ? <EmptyState title="A fila está vazia">Quando um projeto for criado, as etapas aparecem aqui.</EmptyState> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cols.map((c) => {
            const list = d.jobs.filter((j) => j.machine_id === c.id);
            const st = c.m ? MACHINE_STATUS[machineStatus(c.m)] : null;
            return (
              <section key={c.id ?? "any"} aria-label={`Máquina ${c.name}`} className="flex flex-col gap-3">
                <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{c.name}</h2>{st && <Pill tone={st.tone} icon={st.icon}>{st.label}</Pill>}</div>
                {list.length === 0 ? <p className="rounded-md border border-dashed border-border-strong p-4 text-sm text-text-secondary">Nenhuma etapa na fila.</p> : list.map((j, i) => {
                  const p = d.projects.find((x) => x.id === j.project_id);
                  return (
                    <Card key={j.id} className="flex flex-col gap-2 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div><Link href={`/projetos/${j.project_id}`} className="font-medium text-text no-underline hover:underline">{p?.name ?? "Projeto"}</Link><div className="text-xs text-text-muted">{STAGE_LABEL[j.stage]}{j.attempt > 1 ? ` · tentativa ${j.attempt}` : ""}</div></div>
                        <StatusPill meta={JOB_STATUS[j.status]} />
                      </div>
                      {j.status === "running" && <ProgressBar percent={j.progress} etaSeconds={j.eta_seconds} label={`Progresso: ${p?.name}`} />}
                      {p?.paused && <span className="text-xs text-warning">Projeto pausado: esta etapa espera.</span>}
                      <div className="flex gap-1">
                        {j.status === "queued" && <>
                          <form action={moveJobAction.bind(null, j.id, -1)}><Button size="sm" variant="ghost" type="submit" disabled={i === 0 || list[i - 1]?.status === "running"} aria-label="Subir na fila">Subir</Button></form>
                          <form action={moveJobAction.bind(null, j.id, 1)}><Button size="sm" variant="ghost" type="submit" disabled={i === list.length - 1} aria-label="Descer na fila">Descer</Button></form>
                        </>}
                        <form action={cancelJobAction.bind(null, j.project_id, j.id)}><Button size="sm" variant="danger" type="submit">Cancelar</Button></form>
                      </div>
                    </Card>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
