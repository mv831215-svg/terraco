import Link from "next/link";
import { Hero, ProjectShowcase } from "@/components/hero";
import { Live } from "@/components/live";
import { NewProjectButton } from "@/components/new-project";
import { Card, CardTitle, MetricCard } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { LinkButton } from "@/components/ui/button";
import { Pill, StatusPill } from "@/components/ui/pill";
import { ProgressBar } from "@/components/ui/progress";
import { Notice } from "@/components/ui/notice";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { machineStatus, overview } from "@/lib/server/store";
import { ha, num, ago } from "@/lib/format";
import { LICENSE, MACHINE_STATUS, PROJECT_STATUS, STAGE_LABEL } from "@/lib/stages";
import { newProjectData } from "@/lib/server/view";
import { showcase } from "@/lib/server/showcase";

export const metadata = { title: "Visão geral · Aeromi" };

export default async function OverviewPage() {
  const s = await requireSession();
  const o = overview(s.org.id);
  const np = newProjectData(s.org.id);
  const jobs = read((db) => db.jobs.filter((j) => j.org_id === s.org.id && j.status === "running"));
  const live = o.running.some((p) => p.status === "running") || o.machines.some((m) => machineStatus(m) !== "offline");
  const empty = o.running.length === 0 && o.machines.length === 0;
  const show = showcase(s.org.id);
  const ready = o.machines.find((m) => machineStatus(m) !== "offline");
  return (
    <>
      <Live active={live} />
      <h1 className="sr-only">Visão geral</h1>
      <Hero title={s.org.brand_name || "Aeromi"} show={show} machine={ready ? { name: ready.name, license: ready.license_status } : null} action={<NewProjectButton {...np} />} />
      {show && <ProjectShowcase show={show} />}
      <div className="mt-4" />
      {empty ? (
        <EmptyState title="Crie seu primeiro projeto" actions={<><LinkButton href="/maquinas" variant="secondary">Conectar uma máquina</LinkButton></>}>
          Conecte o computador onde está o Agisoft Metashape e crie um projeto: o Aeromi cuida do resto.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Em processamento" value={num(o.metrics.processing)} delta={o.metrics.processing ? "trabalhando agora" : "nada na fila"} tone="running" icon="loader-circle" />
            <MetricCard label="Precisam de conferência" value={num(o.metrics.review)} delta={o.metrics.review ? "revise antes de entregar" : "tudo certo"} tone={o.metrics.review ? "warning" : "success"} icon={o.metrics.review ? "triangle-alert" : "circle-check"} />
            <MetricCard label="Entregues no mês" value={num(o.metrics.delivered)} unit="entregas" />
            <MetricCard label="Hectares no mês" value={num(o.metrics.hectares, 1)} unit="ha" />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardTitle action={<Link href="/projetos" className="text-sm">Ver todos</Link>}>Projetos em andamento</CardTitle>
              {o.running.length === 0 ? <p className="text-sm text-text-secondary">Nenhum projeto em andamento.</p> : (
                <ul className="flex flex-col divide-y divide-border">
                  {o.running.map((p) => {
                    const j = jobs.find((x) => x.project_id === p.id);
                    const m = o.machines.find((x) => x.id === p.machine_id);
                    return (
                      <li key={p.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Link href={`/projetos/${p.id}`} className="font-medium text-text no-underline hover:underline">{p.name}</Link>
                          <StatusPill meta={PROJECT_STATUS[p.status]} />
                        </div>
                        <div className="text-xs text-text-muted">{p.current_stage ? STAGE_LABEL[p.current_stage] : "Aguardando a máquina"}{m ? ` · ${m.name}` : ""}</div>
                        {j && <ProgressBar percent={j.progress} etaSeconds={j.eta_seconds} label={`Progresso de ${p.name}`} />}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
            <div className="flex flex-col gap-4">
              <Card>
                <CardTitle action={<Link href="/maquinas" className="text-sm">Gerenciar</Link>}>Máquinas</CardTitle>
                {o.machines.length === 0 ? <p className="text-sm text-text-secondary">Nenhuma máquina conectada.</p> : (
                  <ul className="flex flex-col gap-3">
                    {o.machines.map((m) => {
                      const st = MACHINE_STATUS[machineStatus(m)];
                      return (
                        <li key={m.id} className="flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{m.name}</span><Pill tone={st.tone} icon={st.icon}>{st.label}</Pill></div>
                          <div className="flex items-center justify-between text-xs text-text-muted"><span>{LICENSE[m.license_status].label}</span><span>{ago(m.last_seen_at)}</span></div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
              <Card>
                <CardTitle>Alertas abertos</CardTitle>
                {o.openAlerts.filter((a) => a.severity !== "info").length === 0 ? <p className="text-sm text-text-secondary">Nenhum alerta pedindo conferência.</p> : (
                  <div className="flex flex-col gap-2">
                    {o.openAlerts.filter((a) => a.severity !== "info").slice(0, 4).map((a) => (
                      <Notice key={a.id} severity={a.severity} title={a.title}><Link href={`/projetos/${a.project_id}?aba=alertas`}>{a.message}</Link></Notice>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
      <p className="mt-6 text-xs text-text-muted">Hectares no mês somam {ha(o.metrics.hectares)} de projetos concluídos neste mês.</p>
    </>
  );
}
