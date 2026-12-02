import Link from "next/link";
import { PageHeader } from "@/components/app-shell";
import { FieldMap } from "@/components/field-map";
import { Live } from "@/components/live";
import { NewProjectButton } from "@/components/new-project";
import { PeriodSelect } from "@/components/period-select";
import { WeatherPanel } from "@/components/weather-panel";
import { LinkButton } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { ArrowRight, Box, Camera, Cpu, FolderOpen, HardDrive, Layers, MapIcon, Mountain, Scan, SprayCan, StateIcon, TriangleAlert } from "@/components/ui/icons";
import { Donut } from "@/components/ui/donut";
import { Pill, StatusPill } from "@/components/ui/pill";
import { ProgressBar } from "@/components/ui/progress";
import { IconTile, Stat, type Tone } from "@/components/ui/stat";
import { requireSession } from "@/lib/server/auth";
import { dashboard } from "@/lib/server/dashboard";
import { machineStatus } from "@/lib/server/store";
import { newProjectData } from "@/lib/server/view";
import { ago, cmPerPx, ha, km, num } from "@/lib/format";
import { LICENSE, MACHINE_STATUS, PROJECT_STATUS, SEVERITY, STAGE_LABEL } from "@/lib/stages";
import type { Severity } from "@/lib/types";

export const metadata = { title: "Painel · Aeromi" };
const ALERT_TONE: Record<Severity, Tone> = { info: "blue", warning: "amber", danger: "red" };
const more = (href: string, label: string) => <Link href={href} className="flex items-center gap-1 text-xs font-semibold no-underline">{label}<ArrowRight size={14} aria-hidden /></Link>;
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const s = await requireSession();
  const { periodo = "" } = await searchParams;
  const days = periodo === "7" || periodo === "30" ? Number(periodo) : 0;
  const d = dashboard(s.org.id, days);
  const np = newProjectData(s.org.id);
  const live = d.projects.some((p) => p.status === "running") || d.machines.some((m) => machineStatus(m) !== "offline");
  const open = d.alerts.filter((a) => !a.resolved_at);
  const review = open.filter((a) => a.severity !== "info").length;
  const f = d.featured;
  const gsd = d.projects.find((p) => p.gsd_cm)?.gsd_cm ?? null;

  const computer = (
    <Card>
      <CardTitle action={more("/maquinas", "Gerenciar")}>Computador e processamento</CardTitle>
      {d.machines.length === 0 ? <p className="text-sm text-text-secondary">Nenhuma máquina conectada.</p> : (
        <ul className="flex flex-col divide-y divide-border">
          {d.machines.slice(0, 3).map((m) => {
            const st = MACHINE_STATUS[machineStatus(m)];
            const lic = LICENSE[m.license_status];
            return (
              <li key={m.id} className="flex flex-col divide-y divide-border">
                <div className="flex items-center gap-3 py-2">
                  <IconTile tone="green" size="sm"><Cpu size={19} /></IconTile>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{m.name}</span><span className="block truncate text-xs text-text-muted">{m.gpu ?? m.cpu ?? "—"} · {ago(m.last_seen_at)}</span></span>
                  <Pill tone={st.tone} icon={st.icon}>{st.label}</Pill>
                </div>
                <div className="flex items-center gap-3 py-2">
                  <IconTile tone="blue" size="sm"><Box size={19} /></IconTile>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">Metashape {m.metashape_version ?? ""}</span><span className="block truncate text-xs text-text-muted">Agisoft</span></span>
                  <Pill tone={lic.tone} icon={lic.icon}>{lic.label}</Pill>
                </div>
                {m.free_disk_gb != null && (
                  <div className="flex items-center gap-3 py-2">
                    <IconTile tone="amber" size="sm"><HardDrive size={19} /></IconTile>
                    <span className="flex-1 text-sm font-semibold">Espaço livre em disco</span>
                    <span className="num text-sm">{num(m.free_disk_gb)} GB</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );

  return (
    <>
      <Live active={live} />
      <PageHeader title="Painel" subtitle={s.org.brand_name ? `Levantamentos de ${s.org.brand_name}` : "Seus levantamentos e aplicações"}
        actions={<><PeriodSelect value={days ? String(days) : ""} /><NewProjectButton {...np} /></>} />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat tone="green" icon={<FolderOpen size={22} />} label="Projetos" value={num(d.projects.length)} note={`${plural(d.done, "pronto", "prontos")}${d.working ? ` · ${num(d.working)} em andamento` : ""}`} />
        <Stat tone="amber" icon={<MapIcon size={22} />} label="Área mapeada" value={ha(d.areaHa || null)} note={gsd ? `resolução ${cmPerPx(gsd)}` : "aguardando o primeiro mapa"} />
        <Stat tone="spray" icon={<SprayCan size={22} />} label="A pulverizar" value={d.sprayProjects ? `${num(d.sprayM2 / 10000, 2)} ha` : "—"} note={d.sprayProjects ? `${plural(d.spraySpots, "mancha", "manchas")} em ${plural(d.sprayProjects, "projeto", "projetos")}` : "nenhuma mancha marcada"} />
        <Stat tone="red" icon={<TriangleAlert size={22} />} label="Alertas abertos" value={num(open.length)} note={review ? plural(review, "pede conferência", "pedem conferência") : open.length ? "só informativos" : "tudo conferido"} />
      </div>

      <WeatherPanel />

      {d.projects.length === 0 ? (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_372px]">
          <EmptyState title={days ? "Nenhum projeto neste período" : "Crie seu primeiro projeto"} actions={<LinkButton href={days ? "/" : "/maquinas"} variant="secondary">{days ? "Ver todo o período" : "Conectar uma máquina"}</LinkButton>}>
            {days ? "Escolha um período maior." : "Conecte o computador onde está o Agisoft Metashape e crie um projeto: o Aeromi cuida do resto."}
          </EmptyState>
          {computer}
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_372px]">
          <Card className="flex flex-col">
            <CardTitle action={f ? more(`/projetos/${f.project.id}?aba=pulverizacao`, "Abrir pulverização") : undefined}>Visão do talhão{f ? ` · ${f.project.name}` : ""}</CardTitle>
            <div className="min-h-[380px] flex-1">
              {f && (f.preview || f.tiles)
                ? <FieldMap key={f.project.id} tiles={f.tiles} imageUrl={f.preview} imageCorners={f.corners} boundary={f.plan?.boundary ?? null} spots={f.plan?.spots ?? []} />
                : <EmptyState title="O mapa aparece quando a prévia chegar">Assim que a exportação terminar, o talhão aparece aqui.</EmptyState>}
            </div>
          </Card>
          <Card id="alertas">
            <CardTitle>Alertas recentes</CardTitle>
            {d.alerts.length === 0 ? <p className="text-sm text-text-secondary">Nenhum alerta.</p> : (
              <ul className="flex flex-col divide-y divide-border">
                {d.alerts.slice(0, 5).map((a) => (
                  <li key={a.id}>
                    <Link href={`/projetos/${a.project_id}?aba=alertas`} className="flex items-start gap-3 py-2 text-text no-underline hover:bg-surface-muted">
                      <IconTile tone={ALERT_TONE[a.severity]} size="sm"><StateIcon name={SEVERITY[a.severity].icon} size={18} /></IconTile>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{a.title}</span>
                        <span className="block text-xs text-text-muted">{d.names.get(a.project_id)} · {SEVERITY[a.severity].label} · {a.resolved_at ? "conferido" : "em aberto"} · {ago(a.created_at)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle action={f ? more(`/projetos/${f.project.id}?aba=etapas`, "Ver detalhes") : undefined}>Dados do levantamento{f ? ` · ${f.project.name}` : ""}</CardTitle>
            {f ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Stat compact tone="green" icon={<Camera size={19} />} label="Fotos alinhadas" value={f.align.total ? `${num(f.align.aligned ?? 0)} de ${num(f.align.total)}` : "—"} percent={f.align.total ? (100 * (f.align.aligned ?? 0)) / f.align.total : undefined} />
                <Stat compact tone="blue" icon={<Scan size={19} />} label="Resolução (GSD)" value={cmPerPx(f.project.gsd_cm)} note={f.tiles ? "mapa em alta resolução" : undefined} />
                <Stat compact tone="amber" icon={<Mountain size={19} />} label="Curvas de nível" value={f.contours ? `${num(f.contours.depois)} · ${km(f.contours.comprimento_km)}` : "—"} note={f.contours ? `${num(f.contours.antes)} linhas brutas limpas` : "sem curvas neste projeto"} />
                <Stat compact tone="spray" icon={<Layers size={19} />} label="Nuvem de pontos" value={f.cloud.points ? `${num(f.cloud.points / 1e6, 1)} mi` : "—"} note={f.cloud.quality ? `qualidade ${f.cloud.quality.replace("media", "média").replace("altissima", "altíssima")}` : undefined} />
              </div>
            ) : <p className="text-sm text-text-secondary">Os dados aparecem quando o processamento avançar.</p>}
          </Card>
          {computer}
          <Card>
            <CardTitle action={<LinkButton size="sm" href="/projetos"><FolderOpen size={14} aria-hidden />Ver todos</LinkButton>}>Projetos</CardTitle>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
              {d.rows.slice(0, 4).map(({ project: p, preview }) => {
                const job = d.jobs.find((j) => j.project_id === p.id && j.status === "running");
                return (
                  <li key={p.id}>
                    <Link href={`/projetos/${p.id}`} className="flex h-full flex-col overflow-hidden rounded-md border border-border text-text no-underline hover:border-brand">
                      <span className="flex h-24 items-center justify-center overflow-hidden bg-surface-sunken text-text-muted">
                        {preview
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={preview} alt="" className="h-full w-full scale-150 object-cover" />
                          : <MapIcon size={28} aria-hidden />}
                      </span>
                      <span className="flex flex-1 flex-col items-start gap-1 p-3">
                        <span className="text-sm font-semibold">{p.name}</span>
                        <span className="text-xs text-text-muted">{p.photos_count ? `${num(p.photos_count)} fotos` : "sem fotos ainda"}{p.area_ha ? ` · ${ha(p.area_ha)}` : ""}</span>
                        <StatusPill meta={PROJECT_STATUS[p.status]} />
                        {job && <span className="w-full"><span className="block text-xs text-text-muted">{STAGE_LABEL[job.stage]}</span><ProgressBar percent={job.progress} etaSeconds={job.eta_seconds} label={`Progresso de ${p.name}`} /></span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card>
            <CardTitle>Situação dos projetos</CardTitle>
            <Donut center={`${Math.round((100 * d.done) / Math.max(1, d.projects.length))}%`} caption="dos projetos prontos"
              parts={[{ label: "Prontos", value: d.done, tone: "success" }, { label: "Em andamento", value: d.working, tone: "info" }, { label: "Outros", value: Math.max(0, d.projects.length - d.done - d.working), tone: "warning" }]} />
          </Card>
        </div>
      )}
    </>
  );
}
