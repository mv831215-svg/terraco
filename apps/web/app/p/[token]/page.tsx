import { MapView } from "@/components/map-view";
import { LinkButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { brandCss, deriveBrand } from "@/lib/brand";
import { openDelivery } from "@/lib/server/store";
import { read } from "@/lib/server/db";
import { signedUrl } from "@/lib/server/storage";
import { bytes, cmPerPx, dateOnly, epsgLabel, ha, num } from "@/lib/format";
import { OUTPUT_LABEL } from "@/lib/stages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Seu levantamento", robots: { index: false, follow: false } };

// W13 — Portal do cliente (público, sem login). Link com token aleatório de 32 bytes, validade e opção de bloquear download.
export default async function PortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = openDelivery(token);
  if (r.state !== "ok" || !("delivery" in r)) {
    const company = "org" in r && r.org ? (r.org.brand_name || r.org.name) : "a empresa responsável";
    return (
      <main className="flex min-h-screen items-center justify-center bg-bg p-4">
        <Card className="max-w-md text-center"><h1 className="mb-2 text-xl font-semibold">Link indisponível</h1><p className="text-sm text-text-secondary">Este link não está mais disponível. Fale com {company}.</p></Card>
      </main>
    );
  }
  const { org, delivery, project, outputs, mapOutputs, client } = r;
  const brand = deriveBrand(org.brand_color);
  const geo = mapOutputs.find((o) => o.type === "contours_geojson");
  const prev = mapOutputs.find((o) => o.type === "preview_png");
  const exportMetrics = read((db) => [...db.jobs].reverse().find((j) => j.project_id === project.id && j.stage === "export" && j.status === "done" && j.metrics["preview_bounds"])?.metrics);
  const contoursMetrics = read((db) => [...db.jobs].reverse().find((j) => j.project_id === project.id && j.stage === "contours" && j.status === "done")?.metrics);
  const corners = (exportMetrics?.["preview_bounds"] as [number, number][] | undefined) ?? null;
  const c = contoursMetrics?.["contours"] as { mestras: number } | undefined;
  const files = outputs.filter((o) => o.type !== "project_psx");
  return (
    <div className="brand-scope flex min-h-screen flex-col bg-bg">
      <style>{brandCss(brand)}</style>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 md:px-6">
        <div className="flex items-center gap-3">
          {org.brand_logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={org.brand_logo_url} alt="" className="h-8 w-8 rounded-sm object-contain" />
          ) : <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-sm bg-brand font-semibold text-brand-fg">{(org.brand_name || org.name).slice(0, 1).toUpperCase()}</span>}
          <div><div className="text-sm font-semibold">{org.brand_name || org.name}</div><div className="text-xs text-text-muted">Levantamento aéreo</div></div>
        </div>
        <div className="text-right"><h1 className="text-lg font-semibold">{project.name}</h1><p className="text-xs text-text-secondary">Voo de {dateOnly(project.created_at)}{client ? ` · ${client.name}` : ""}</p></div>
        <div className="flex gap-2">
          <LinkButton href="#mapa" variant="secondary">Medir</LinkButton>
          {delivery.allow_download && <LinkButton href="#arquivos" variant="primary">Baixar arquivos</LinkButton>}
        </div>
      </header>
      {delivery.message && <div className="border-b border-border bg-brand-subtle px-4 py-3 text-sm text-brand-subtle-fg md:px-6">{delivery.message}</div>}
      <div className="grid flex-1 gap-0 lg:grid-cols-[1fr_300px]">
        <section id="mapa" aria-label="Mapa" className="h-[60vh] min-h-[360px] p-4 lg:h-auto">
          {geo || prev ? <MapView geojsonUrl={geo ? signedUrl(geo.id, "GET", 1800) : null} imageUrl={prev ? signedUrl(prev.id, "GET", 1800) : null} imageCorners={corners} /> : <Notice severity="info" title="O mapa ainda não está disponível" />}
        </section>
        <aside className="flex flex-col gap-4 border-l border-border bg-surface p-4">
          <div>
            <h2 className="mb-2 text-md font-semibold">Resumo</h2>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
              <dt className="text-text-secondary">Área</dt><dd className="num">{ha(project.area_ha)}</dd>
              <dt className="text-text-secondary">Resolução</dt><dd className="num">{cmPerPx(project.gsd_cm)}</dd>
              <dt className="text-text-secondary">Intervalo das curvas</dt><dd className="num">1 m</dd>
              {c && <><dt className="text-text-secondary">Curvas mestras</dt><dd className="num">{num(c.mestras)}</dd></>}
              <dt className="text-text-secondary">Sistema de coordenadas</dt><dd className="num">{epsgLabel(project.crs_epsg)}</dd>
            </dl>
          </div>
          <div id="arquivos">
            <h2 className="mb-2 text-md font-semibold">Arquivos</h2>
            <ul className="flex flex-col gap-2">
              {files.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>{OUTPUT_LABEL[o.type] ?? o.type}<span className="num block text-xs text-text-muted">{bytes(o.size_bytes)}</span></span>
                  {delivery.allow_download && o.storage_path ? <LinkButton size="sm" variant="secondary" href={signedUrl(o.id, "GET", 900, o.filename)}>Baixar</LinkButton>
                    : !delivery.allow_download ? <Pill tone="neutral" icon="info">Só visualização</Pill> : <Pill tone="running" icon="loader-circle">Preparando</Pill>}
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-auto border-t border-border pt-3 text-xs text-text-secondary">Dúvidas? Fale com {org.brand_name || org.name}. Link válido até {dateOnly(delivery.expires_at)}.</div>
        </aside>
      </div>
    </div>
  );
}
