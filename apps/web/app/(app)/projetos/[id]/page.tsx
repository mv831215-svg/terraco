import Link from "next/link";
import { notFound } from "next/navigation";
import { cancelJobAction, pauseAction, reprocessAction, requestMapAction, resolveAlertAction, uploadOutputAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { DeliveryDialog } from "@/components/delivery-dialog";
import { ExportData } from "@/components/export-data";
import { SprayEditor } from "@/components/spray-editor";
import { sprayPlan } from "@/lib/server/spray";
import { AddPhotos, OpenFolder } from "@/components/desktop";
import { Live } from "@/components/live";
import { MapView } from "@/components/map-view";
import { Button, LinkButton } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Pill, StatusPill } from "@/components/ui/pill";
import { ProgressBar } from "@/components/ui/progress";
import { Table, Td, Th } from "@/components/ui/table";
import { Check, Clock, LoaderCircle, Minus, X } from "@/components/ui/icons";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { signedUrl } from "@/lib/server/storage";
import { localMode } from "@/lib/server/local";
import { tileSet } from "@/lib/server/tiles";
import { visibleProfiles } from "@/lib/server/store";
import { cmPerPx, dateTime, bytes, duration, epsgLabel, ha, km, num } from "@/lib/format";
import { cn } from "@/lib/cn";
import { DELIVERABLE_OUTPUTS, JOB_STATUS, OUTPUT_LABEL, PROJECT_STATUS, SEVERITY, STAGE_LABEL, STAGE_ORDER, STAGE_SHORT } from "@/lib/stages";
import type { Job, Stage } from "@/lib/types";

const STEP = {
  done: { tone: "border-brand bg-brand text-brand-fg", Icon: Check, label: "Concluída" },
  running: { tone: "border-running-border bg-running-bg text-running", Icon: LoaderCircle, label: "Processando" },
  failed: { tone: "border-danger-border bg-danger-bg text-danger", Icon: X, label: "Falhou" },
  skipped: { tone: "border-border bg-surface-sunken text-text-muted", Icon: Minus, label: "Pulada" },
  queued: { tone: "border-info-border bg-info-bg text-info", Icon: Clock, label: "Na fila" },
  future: { tone: "border-border-strong bg-surface text-text-muted", Icon: Clock, label: "Pendente" },
} as const;

type SP = Promise<{ aba?: string; etapa?: string; entregar?: string }>;
const TABS = [["mapa", "Mapa"], ["pulverizacao", "Pulverização"], ["etapas", "Etapas"], ["alertas", "Alertas"], ["arquivos", "Arquivos"], ["registro", "Registro"]] as const;

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const s = await requireSession();
  const { id } = await params;
  const q = await searchParams;
  const aba = TABS.some((t) => t[0] === q.aba) ? (q.aba as string) : "mapa";
  const d = read((db) => {
    const p = db.projects.find((x) => x.id === id && x.org_id === s.org.id);
    if (!p) return null;
    const jobs = db.jobs.filter((j) => j.project_id === p.id).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.position - b.position);
    return {
      p, jobs, client: db.clients.find((c) => c.id === p.client_id) ?? null, machine: db.machines.find((m) => m.id === p.machine_id) ?? null,
      profile: db.processing_profiles.find((x) => x.id === p.profile_id) ?? null,
      alerts: db.alerts.filter((a) => a.project_id === p.id).sort((a, b) => b.created_at.localeCompare(a.created_at)),
      outputs: db.outputs.filter((o) => o.project_id === p.id), logs: db.logs.filter((l) => l.project_id === p.id).slice(-200),
    };
  });
  if (!d) notFound();
  const { p, jobs, client, machine, profile, alerts, outputs, logs } = d;
  const skips = profile?.skip_stages ?? [];
  const latest = (stage: Stage): Job | undefined => [...jobs].reverse().find((j) => j.stage === stage);
  const running = jobs.find((j) => j.status === "running");
  const failedJob = p.status === "failed" ? [...jobs].reverse().find((j) => j.status === "failed") : undefined;
  const openAlerts = alerts.filter((a) => !a.resolved_at);
  const needReview = openAlerts.filter((a) => a.severity !== "info");
  const selected = (STAGE_ORDER as string[]).includes(q.etapa ?? "") ? (q.etapa as Stage) : (running?.stage ?? failedJob?.stage ?? "photo_check") as Stage;
  const geo = outputs.find((o) => o.type === "contours_geojson" && o.storage_path);
  const prev = outputs.find((o) => o.type === "preview_png" && o.storage_path);
  const exportJob = [...jobs].reverse().find((j) => j.stage === "export" && j.status === "done" && j.metrics["preview_bounds"]);
  const corners = (exportJob?.metrics["preview_bounds"] as [number, number][] | undefined) ?? null;
  const cj = [...jobs].reverse().find((j) => j.stage === "contours" && j.status === "done");
  const c = cj?.metrics["contours"] as { antes: number; depois: number; mestras: number; comprimento_km: number; corrigido_pct: number } | undefined;
  const profiles = visibleProfiles(s.org.id);
  const canDeliver = p.status === "done" || p.status === "needs_review" || p.status === "delivered";
  const tabHref = (t: string) => `/projetos/${p.id}?aba=${t}`;
  const local = localMode();
  const tiles = local ? tileSet(s.org.id, p.id) : null;
  const lowResolution = local && !tiles && !running && p.status !== "queued" && Boolean(prev) && Boolean(exportJob);
  const resultFile = outputs.find((o) => o.type === "orthomosaic_tif" && o.local_path) ?? outputs.find((o) => o.local_path);
  // os valores de índice vêm desmarcados: o arquivo é grande e raramente vai para o cliente
  const exportItems = outputs.filter((o) => DELIVERABLE_OUTPUTS.has(o.type) && o.local_path)
    .map((o) => ({ id: o.id, label: OUTPUT_LABEL[o.type] ?? o.type, filename: o.filename, size: o.size_bytes, checked: o.type !== "vari_values_tif" }));

  return (
    <>
      <Live active={Boolean(running) || p.status === "queued" || p.status === "draft"} />
      <PageHeader
        title={p.name}
        badge={<StatusPill meta={PROJECT_STATUS[p.status]} />}
        subtitle={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{client?.name ?? "Sem cliente"}</span><span>{p.photos_count ? `${num(p.photos_count)} fotos` : "fotos ainda não checadas"}</span>
          <span>Perfil: {profile?.name ?? "—"}</span><span>Máquina: {machine?.name ?? "—"}</span>
          <span className="num">{epsgLabel(p.crs_epsg)}</span><span className="num">GSD {cmPerPx(p.gsd_cm)}</span><span className="num">{ha(p.area_ha)}</span>
        </span>}
        actions={<>
          {["running", "queued", "draft"].includes(p.status) && <form action={pauseAction.bind(null, p.id, !p.paused)}><Button type="submit" variant="secondary">{p.paused ? "Retomar" : "Pausar"}</Button></form>}
          {local && canDeliver && resultFile?.local_path && <OpenFolder path={resultFile.local_path} label="Abrir pasta dos resultados" variant="secondary" />}
          {local && canDeliver && exportItems.length > 0 && <ExportData projectId={p.id} items={exportItems} variant={aba === "pulverizacao" ? "secondary" : "primary"} />}
          {!local && canDeliver && <DeliveryDialog variant={aba === "pulverizacao" ? "secondary" : "primary"} projectId={p.id} projectName={p.name} defaultOpen={q.entregar === "1"} openAlerts={needReview.map((a) => ({ id: a.id, title: a.title, message: a.message, severity: a.severity }))}
            outputs={outputs.filter((o) => DELIVERABLE_OUTPUTS.has(o.type)).map((o) => ({ id: o.id, label: OUTPUT_LABEL[o.type] ?? o.type, filename: o.filename, size: o.size_bytes, onCloud: Boolean(o.storage_path) }))} />}
        </>}
      />

      {p.paused && <Notice severity="info" title="Projeto pausado" className="mb-4">As próximas etapas esperam. Use “Retomar” para continuar.</Notice>}
      {p.status === "needs_review" && <Notice severity="warning" title="Este projeto precisa de conferência" className="mb-4">Confira os alertas abaixo e marque como conferidos antes de {localMode() ? "usar os resultados" : "entregar ao cliente"}.</Notice>}
      {local && p.status === "draft" && !running && !p.paused && <AddPhotos projectId={p.id} projectName={p.name} />}
      {!local && p.status === "draft" && !running && <Notice severity="info" title="Aguardando a máquina" className="mb-4">A máquina {machine?.name ?? ""} vai pedir a pasta das fotos para começar. As fotos ficam no computador do operador.</Notice>}
      {failedJob && (
        <Notice severity="danger" title={`A etapa “${STAGE_LABEL[failedJob.stage]}” falhou`} className="mb-4"
          actions={<form action={reprocessAction.bind(null, p.id, failedJob.stage)}><Button type="submit" size="sm" variant="secondary">Tentar de novo</Button></form>}>
          {failedJob.error_message ?? "Sem detalhes."}
        </Notice>
      )}

      {/* projeto pronto, na pulverização: a linha de etapas dá lugar ao mapa */}
      {!(aba === "pulverizacao" && !running && p.status === "done") && (
        <ol aria-label="Linha de etapas" className="mb-4 flex overflow-x-auto rounded-lg border border-border bg-surface px-2 py-3 shadow-sm">
          {STAGE_ORDER.map((st, i) => {
            const j = latest(st);
            const skipped = skips.includes(st);
            const status = skipped ? "skipped" : (j?.status ?? "future");
            const { tone, Icon, label } = STEP[status]; // cada estado tem um desenho próprio, além da cor e da palavra
            return (
              <li key={st} className="relative min-w-[76px] flex-1">
                {i > 0 && <span aria-hidden className={cn("absolute right-1/2 top-3 h-0.5 w-full", status === "done" ? "bg-brand-border" : "bg-border")} />}
                <Link href={`/projetos/${p.id}?aba=etapas&etapa=${st}`} title={`${STAGE_LABEL[st]}: ${label}`} aria-current={selected === st && aba === "etapas" ? "step" : undefined} className={cn("relative flex flex-col items-center gap-1 rounded-sm text-xs text-text-secondary no-underline", selected === st && aba === "etapas" && "font-bold text-text")}>
                  <span className={cn("z-10 flex h-6 w-6 items-center justify-center rounded-full border", tone)}><Icon size={14} aria-hidden className={status === "running" ? "animate-spin" : undefined} /></span>
                  <span className="whitespace-nowrap">{STAGE_SHORT[st]}</span>
                  {status === "done" ? <span className="sr-only">{label}</span> : <span className="whitespace-nowrap text-text-muted">{label}{status === "running" && j ? <span className="num"> {num(j.progress)}%</span> : null}</span>}
                </Link>
              </li>
            );
          })}
        </ol>
      )}
      {running && <Card className="mb-5"><div className="mb-2 flex items-center justify-between gap-2 text-sm"><span className="font-medium">{STAGE_LABEL[running.stage]}</span><form action={cancelJobAction.bind(null, p.id, running.id)}><Button size="sm" variant="danger" type="submit">Cancelar etapa</Button></form></div><ProgressBar percent={running.progress} etaSeconds={running.eta_seconds} label={`Progresso: ${STAGE_LABEL[running.stage]}`} /></Card>}

      <nav aria-label="Abas do projeto" className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {TABS.map(([k, label]) => (
          <Link key={k} href={tabHref(k)} aria-current={aba === k ? "page" : undefined} className={cn("flex h-control items-center whitespace-nowrap rounded-sm border px-4 text-sm font-semibold no-underline", aba === k ? "border-brand bg-brand-subtle text-brand-subtle-fg" : "border-border bg-surface text-text-secondary hover:bg-surface-sunken")}>
            {label}{k === "alertas" && needReview.length ? <span className="num ml-2 rounded-sm bg-warning-bg px-1.5 text-xs text-warning">{needReview.length}</span> : null}
          </Link>
        ))}
      </nav>

      {aba === "mapa" && lowResolution && (
        <Notice severity="info" title="Este projeto só tem o mapa reduzido" className="mb-4"
          actions={<form action={requestMapAction.bind(null, p.id)}><Button type="submit" size="sm" variant="secondary">Gerar mapa em alta resolução</Button></form>}>
          Leva menos de um minuto. Não repete o processamento nem altera os outros arquivos.
        </Notice>
      )}

      {aba === "mapa" && (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
          <div className="h-[max(520px,calc(100vh-300px))]">
            {geo || prev || tiles ? <MapView tiles={tiles} geojsonUrl={geo ? signedUrl(geo.id, "GET", 900) : null} imageUrl={prev ? signedUrl(prev.id, "GET", 900) : null} imageCorners={corners} />
              : <EmptyState title="O mapa aparece quando a prévia chegar">Assim que a máquina terminar a exportação, o ortomosaico e as curvas aparecem aqui.</EmptyState>}
          </div>
          <div className="flex flex-col gap-4">
            <Card>
              <CardTitle>Alertas</CardTitle>
              {openAlerts.length === 0 ? <p className="text-sm text-text-secondary">Nenhum alerta em aberto.</p> : (
                <div className="flex flex-col gap-2">
                  {openAlerts.map((a) => (
                    <Notice key={a.id} severity={a.severity} title={a.title} actions={<>
                      <LinkButton size="sm" variant="ghost" href={tabHref("mapa")}>Ver no mapa</LinkButton>
                      <form action={resolveAlertAction.bind(null, p.id, a.id)}><Button size="sm" variant="secondary" type="submit">Marcar como conferido</Button></form>
                      {a.severity !== "info" && <LinkButton size="sm" variant="ghost" href={`${tabHref("etapas")}&etapa=contours`}>Reprocessar com outro perfil</LinkButton>}
                    </>}>{a.message}</Notice>
                  ))}
                </div>
              )}
            </Card>
            {c && (
              <Card>
                <CardTitle>Curvas de nível</CardTitle>
                <div className="num text-2xl font-semibold">{num(c.antes)} → {num(c.depois)}</div>
                <p className="text-xs text-text-muted">linhas brutas → curvas limpas</p>
                <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1 text-sm">
                  <dt className="text-text-secondary">Curvas mestras</dt><dd className="num">{num(c.mestras)}</dd>
                  <dt className="text-text-secondary">Extensão</dt><dd className="num">{km(c.comprimento_km)}</dd>
                  <dt className="text-text-secondary">Terreno corrigido</dt><dd className="num">{num(c.corrigido_pct, 1)}%</dd>
                </dl>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(["contours_dxf", "contours_shp"] as const).map((t) => { const o = outputs.find((x) => x.type === t); if (!o) return null; if (local && o.local_path) return <OpenFolder key={t} path={o.local_path} label={t === "contours_dxf" ? "DXF" : "SHP"} variant="secondary" />; return o.storage_path ? <LinkButton key={t} size="sm" variant="secondary" href={signedUrl(o.id, "GET", 900, o.filename)}>{t === "contours_dxf" ? "DXF" : "SHP"}</LinkButton> : <Pill key={t} tone="neutral" icon="info">{t === "contours_dxf" ? "DXF" : "SHP"} na máquina</Pill>; })}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {aba === "pulverizacao" && (prev || tiles
        ? <SprayEditor projectId={p.id} initial={sprayPlan(s.org.id, p.id)} tiles={tiles} imageUrl={prev ? signedUrl(prev.id, "GET", 900) : null} imageCorners={corners} canDetect={Boolean(tiles)} local={local} />
        : <EmptyState title="A pulverização precisa do mapa">Assim que a exportação terminar, você marca aqui o talhão e as manchas a pulverizar.</EmptyState>)}

      {aba === "etapas" && (() => {
        const j = latest(selected);
        const params = profile?.params[selected] ?? {};
        const stageLogs = logs.filter((l) => l.text.includes(`“${selected}”`) || l.text.startsWith(`[${selected}]`));
        const metricEntries = Object.entries(j?.metrics ?? {}).filter(([k, v]) => k !== "last_message" && typeof v !== "object");
        return (
          <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
            <Card>
              <CardTitle action={j ? <StatusPill meta={JOB_STATUS[j.status]} /> : skips.includes(selected) ? <Pill tone="neutral" icon="info">Pulada pelo perfil</Pill> : <Pill tone="neutral" icon="clock">Pendente</Pill>}>{STAGE_LABEL[selected]}</CardTitle>
              <dl className="mb-4 grid grid-cols-[160px_1fr] gap-y-1 text-sm">
                <dt className="text-text-muted">Tentativa</dt><dd className="num">{j?.attempt ?? "—"}</dd>
                <dt className="text-text-muted">Início</dt><dd>{dateTime(j?.started_at)}</dd>
                <dt className="text-text-muted">Tempo</dt><dd className="num">{j?.started_at && j.finished_at ? duration((new Date(j.finished_at).getTime() - new Date(j.started_at).getTime()) / 1000) : "—"}</dd>
                {metricEntries.map(([k, v]) => (<><dt key={`k${k}`} className="text-text-muted">{k}</dt><dd key={`v${k}`} className="num break-all">{String(v)}</dd></>))}
              </dl>
              <h4 className="mb-2 text-sm font-semibold">Parâmetros usados</h4>
              {Object.keys(params).length === 0 ? <p className="text-sm text-text-secondary">Esta etapa não tem parâmetros no perfil.</p> : (
                <dl className="grid grid-cols-[220px_1fr] gap-y-1 rounded-sm bg-surface-muted p-3 text-sm">
                  {Object.entries(params).map(([k, v]) => (<><dt key={`pk${k}`} className="num text-text-secondary">{k}</dt><dd key={`pv${k}`} className="num">{JSON.stringify(v)}</dd></>))}
                </dl>
              )}
              <h4 className="mb-2 mt-4 text-sm font-semibold">Registro da etapa</h4>
              <pre className="num max-h-60 overflow-auto rounded-sm bg-surface-muted p-3 text-xs">{stageLogs.length ? stageLogs.map((l) => `${dateTime(l.ts)}  ${l.text}`).join("\n") : "Sem registros desta etapa."}</pre>
            </Card>
            <Card>
              <CardTitle>Ações</CardTitle>
              <form action={reprocessAction.bind(null, p.id, selected)} className="flex flex-col gap-3">
                <label className="text-sm font-medium" htmlFor="rp-profile">Perfil para reprocessar</label>
                <Select id="rp-profile" name="profile_id" defaultValue={profile?.id ?? ""}>{profiles.map((x) => <option key={x.id} value={x.id}>{x.name}{x.org_id ? ` (v${x.version})` : ""}</option>)}</Select>
                <Button type="submit" variant="secondary" disabled={Boolean(running)}>Reprocessar a partir desta etapa</Button>
                <p className="text-xs text-text-muted">Refaz esta etapa e as seguintes. Trocar o perfil vale para o reprocessamento.</p>
              </form>
            </Card>
          </div>
        );
      })()}

      {aba === "alertas" && (alerts.length === 0 ? <EmptyState title="Sem alertas neste projeto" /> : (
        <div className="flex max-w-3xl flex-col gap-2">
          {alerts.map((a) => (
            <Notice key={a.id} severity={a.severity} title={`${a.title}${a.resolved_at ? " — conferido" : ""}`} actions={!a.resolved_at ? <form action={resolveAlertAction.bind(null, p.id, a.id)}><Button size="sm" variant="secondary" type="submit">Marcar como conferido</Button></form> : undefined}>
              {a.message}<span className="num ml-2 text-xs text-text-muted">{a.code} · {SEVERITY[a.severity].label}</span>
            </Notice>
          ))}
        </div>
      ))}

      {aba === "arquivos" && (outputs.length === 0 ? <EmptyState title="Ainda não há arquivos">Os arquivos aparecem conforme a máquina termina cada etapa.</EmptyState> : (
        <Table>
          <thead><tr><Th>Arquivo</Th><Th>Tipo</Th><Th align="right">Tamanho</Th><Th>Local</Th><Th>Ações</Th></tr></thead>
          <tbody>
            {outputs.map((o) => (
              <tr key={o.id}>
                <Td className="num break-all">{o.filename}</Td><Td>{OUTPUT_LABEL[o.type] ?? o.type}</Td><Td align="right" mono>{bytes(o.size_bytes)}</Td>
                <Td>{local ? <Pill tone="success" icon="circle-check">Neste computador</Pill> : o.storage_path ? <Pill tone="success" icon="circle-check">Na nuvem</Pill> : <Pill tone="neutral" icon="info">Na máquina {machine?.name ?? ""}</Pill>}</Td>
                <Td>{local ? (o.local_path ? <OpenFolder path={o.local_path} /> : <span className="text-xs text-text-muted">—</span>) : o.storage_path ? <LinkButton size="sm" variant="ghost" href={signedUrl(o.id, "GET", 900, o.filename)}>Baixar</LinkButton>
                  : o.type !== "project_psx" ? <form action={uploadOutputAction.bind(null, p.id, o.id)}><Button size="sm" variant="ghost" type="submit">Enviar à nuvem</Button></form> : <span className="text-xs text-text-muted">só na máquina</span>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ))}

      {aba === "registro" && (
        <pre className="num max-h-[520px] overflow-auto rounded-md border border-border bg-surface-muted p-4 text-xs leading-normal" aria-label="Registro do projeto">
          {logs.length ? logs.map((l) => `${dateTime(l.ts)}  ${l.level === "error" ? "ERRO " : l.level === "warning" ? "AVISO" : "INFO "}  ${l.text}`).join("\n") : "Sem registros ainda."}
        </pre>
      )}
    </>
  );
}
