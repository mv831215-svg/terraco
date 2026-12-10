"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { ProgressBar } from "@/components/ui/progress";
import { Check, Download, Eraser, PenLine, Pentagon, Search, Undo2, X } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { num } from "@/lib/format";
import { addBaseLayers, cssVar, type BaseMap } from "@/lib/map-base";
import { closeRing, overlapping, selfIntersects, summarize } from "@/lib/spray";
import type { LngLat, Sensitivity, Spot, SprayPlan } from "@/lib/types";

type Mode = "boundary" | "spot" | "erase" | null;
interface Drawing { boundary: LngLat[] | null; spots: Spot[]; mapped_m2: number | null }
type Export = Pick<SprayPlan, "boundary" | "spots" | "rate_l_ha" | "sensitivity" | "min_area_m2" | "margin_m" | "mapped_m2">;

const parse = (v: string) => Number(v.trim().replace(",", "."));
const show = (v: number) => String(v).replace(".", ",");
const feature = (rings: LngLat[][], properties: Record<string, unknown> = {}) =>
  ({ type: "Feature" as const, properties, geometry: { type: "Polygon" as const, coordinates: rings.map(closeRing) } });

/** Aplicação localizada em taxa fixa: talhão, manchas (busca automática e desenho) e exportação para o drone. */
export function SprayEditor({ projectId, initial, canDetect, local, ...base }: BaseMap & { projectId: string; initial: SprayPlan; canDetect: boolean; local: boolean }) {
  const [drawing, setDrawing] = useState<Drawing>({ boundary: initial.boundary, spots: initial.spots, mapped_m2: initial.mapped_m2 });
  const [history, setHistory] = useState<Drawing[]>([]);
  const [rate, setRate] = useState(show(initial.rate_l_ha));
  const [sensitivity, setSensitivity] = useState<Sensitivity>(initial.sensitivity);
  const [minArea, setMinArea] = useState(show(initial.min_area_m2));
  const [margin, setMargin] = useState(show(initial.margin_m));
  const [mode, setMode] = useState<Mode>(null);
  const [draft, setDraft] = useState<LngLat[]>([]);
  const [detecting, setDetecting] = useState<number | null>(null);
  const [message, setMessage] = useState<{ severity: "info" | "warning" | "danger"; title: string; text: string } | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [exporting, setExporting] = useState(false);
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);

  const rateValue = parse(rate);
  const rateOk = rateValue > 0 && rateValue <= 200;
  const minValue = parse(minArea);
  const marginValue = parse(margin);
  const paramsOk = minValue >= 0 && minValue <= 10000 && marginValue >= 0 && marginValue <= 20;
  // enquanto um campo está inválido (vazio, zero), continua gravado o último valor aceito
  const good = useRef({ rate: initial.rate_l_ha, min: initial.min_area_m2, margin: initial.margin_m });
  if (rateOk) good.current.rate = rateValue;
  if (paramsOk) Object.assign(good.current, { min: minValue, margin: marginValue });
  const { rate: goodRate, min: goodMin, margin: goodMargin } = good.current;
  const plan: Export = useMemo(() => ({ ...drawing, rate_l_ha: goodRate, sensitivity, min_area_m2: goodMin, margin_m: goodMargin }), [drawing, goodRate, sensitivity, goodMin, goodMargin]);
  const summary = useMemo(() => summarize(plan), [plan]);
  const overlaps = useMemo(() => overlapping(drawing.spots), [drawing.spots]);

  // identidade estável de cada mancha: o clique para apagar não depende da posição na lista
  const ids = useRef(new WeakMap<Spot, number>());
  const nextId = useRef(1);
  const idOf = useCallback((s: Spot) => {
    let id = ids.current.get(s);
    if (!id) { id = nextId.current++; ids.current.set(s, id); }
    return id;
  }, []);

  const change = useCallback((next: (d: Drawing) => Drawing) => {
    setDrawing((d) => { setHistory((h) => [...h.slice(-19), d]); return next(d); });
  }, []);
  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setDrawing(last);
    setHistory(history.slice(0, -1));
  };

  // ------------------------------------------------------------------ salvar sozinho
  const latest = useRef(plan);
  latest.current = plan;
  const saved = useRef(JSON.stringify(plan));
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const save = useCallback(() => {
    queue.current = queue.current.then(async () => { // um pedido por vez: o último sempre vence
      const body = JSON.stringify(latest.current);
      if (body === saved.current) { setSaveState("saved"); return true; }
      setSaveState("saving");
      try {
        const r = await fetch(`/api/spray/${projectId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Não consegui salvar.");
        saved.current = body;
        setSaveState("saved");
        return true;
      } catch (e) {
        setSaveState("error");
        setMessage({ severity: "danger", title: "As mudanças não foram salvas", text: e instanceof Error ? e.message : "Não consegui salvar." });
        return false;
      }
    });
    return queue.current;
  }, [projectId]);
  useEffect(() => {
    if (JSON.stringify(plan) === saved.current) return;
    setSaveState("saving");
    const t = setTimeout(save, 500);
    return () => clearTimeout(t);
  }, [plan, save]);
  useEffect(() => () => { void save(); }, [save]); // saindo da aba: grava o que faltou

  // voltando pelo histórico do navegador a página pode vir antiga: confere o que está gravado
  useEffect(() => {
    let alive = true;
    (async () => {
      const r = await fetch(`/api/spray/${projectId}?formato=plano`, { cache: "no-store" }).catch(() => null);
      const stored = r?.ok ? ((await r.json()) as { plan: SprayPlan | null }).plan : null;
      if (!alive || !stored || stored.updated_at === initial.updated_at || JSON.stringify(latest.current) !== saved.current) return;
      const next: Export = { boundary: stored.boundary, spots: stored.spots, mapped_m2: stored.mapped_m2, rate_l_ha: stored.rate_l_ha, sensitivity: stored.sensitivity, min_area_m2: stored.min_area_m2, margin_m: stored.margin_m };
      saved.current = JSON.stringify({ boundary: next.boundary, spots: next.spots, mapped_m2: next.mapped_m2, rate_l_ha: next.rate_l_ha, sensitivity: next.sensitivity, min_area_m2: next.min_area_m2, margin_m: next.margin_m });
      setDrawing({ boundary: next.boundary, spots: next.spots, mapped_m2: next.mapped_m2 });
      setRate(show(next.rate_l_ha)); setSensitivity(next.sensitivity); setMinArea(show(next.min_area_m2)); setMargin(show(next.margin_m)); setHistory([]);
    })();
    return () => { alive = false; };
  }, [projectId, initial.updated_at]);

  // ------------------------------------------------------------------ mapa
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const maplibre = (await import("maplibre-gl")).default;
        if (cancelled || !el.current) return;
        const map = new maplibre.Map({
          container: el.current,
          style: { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": cssVar("--surface-sunken") } }] },
          center: [0, 0], zoom: 1, maxZoom: 24, attributionControl: false, dragRotate: false,
        });
        mapRef.current = map;
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
        map.on("load", () => {
          let bounds: [[number, number], [number, number]] | null = null;
          const extend = (lon: number, lat: number) => { bounds = bounds ? [[Math.min(bounds[0][0], lon), Math.min(bounds[0][1], lat)], [Math.max(bounds[1][0], lon), Math.max(bounds[1][1], lat)]] : [[lon, lat], [lon, lat]]; };
          addBaseLayers(map, base, extend);
          const empty = { type: "FeatureCollection" as const, features: [] };
          for (const id of ["manchas", "talhao", "rascunho"]) map.addSource(id, { type: "geojson", data: empty, tolerance: 0.1 });
          map.addLayer({ id: "manchas-area", type: "fill", source: "manchas", paint: { "fill-color": cssVar("--map-spray-fill") } });
          map.addLayer({ id: "manchas-borda", type: "line", source: "manchas", paint: { "line-color": cssVar("--map-spray"), "line-width": 1.5 } });
          map.addLayer({ id: "talhao", type: "line", source: "talhao", paint: { "line-color": cssVar("--map-boundary"), "line-width": 2.5, "line-dasharray": [3, 2] } });
          map.addLayer({ id: "rascunho-linha", type: "line", source: "rascunho", paint: { "line-color": cssVar("--brand"), "line-width": 2 } });
          map.addLayer({ id: "rascunho-pontos", type: "circle", source: "rascunho", filter: ["==", "$type", "Point"], paint: { "circle-color": cssVar("--brand"), "circle-radius": 5, "circle-stroke-color": cssVar("--map-boundary"), "circle-stroke-width": 1.5 } });
          const talhao = latest.current.boundary; // com talhão desenhado, o mapa abre nele
          if (talhao) { bounds = null; talhao.forEach(([lon, lat]) => extend(lon, lat)); }
          if (bounds) map.fitBounds(bounds, { padding: 32, animate: false });
          setReady(true);
        });
        map.on("error", () => setMapError("Não foi possível carregar o mapa."));
      } catch {
        setMapError("Não consegui iniciar o mapa (WebGL indisponível).");
      }
    })();
    return () => { cancelled = true; mapRef.current?.remove(); mapRef.current = null; };
  }, [base.imageUrl?.split("?")[0], base.tiles?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  const setData = (id: string, features: unknown[]) =>
    (mapRef.current?.getSource(id) as import("maplibre-gl").GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: features as never });
  useEffect(() => { if (ready) setData("manchas", drawing.spots.map((s) => feature(s.rings, { k: idOf(s) }))); }, [drawing.spots, ready, idOf]);
  useEffect(() => { if (ready) setData("talhao", drawing.boundary ? [feature([drawing.boundary])] : []); }, [drawing.boundary, ready]);
  useEffect(() => {
    if (!ready) return;
    setData("rascunho", [
      ...(draft.length > 1 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: draft.length > 2 ? closeRing(draft) : draft } }] : []),
      ...draft.map((c) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: c } })),
    ]);
  }, [draft, ready]);

  // ------------------------------------------------------------------ desenhar e apagar
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const finish = useCallback(() => {
    const pts = draftRef.current;
    if (pts.length < 3) return setMessage({ severity: "warning", title: "Faltam pontos", text: "Marque pelo menos 3 pontos no mapa." });
    if (selfIntersects(pts)) return setMessage({ severity: "warning", title: "As linhas se cruzam", text: "Contorne a área sem cruzar as linhas. Use “Desfazer ponto” ou recomece." });
    change((d) => (mode === "boundary" ? { ...d, boundary: pts } : { ...d, spots: [...d.spots, { rings: [pts], source: "manual" }] }));
    setDraft([]);
    setMessage(null);
    if (mode === "boundary") setMode(null); // o talhão é um só; manchas podem ser desenhadas em sequência
  }, [change, mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !mode) return;
    const onClick = (e: import("maplibre-gl").MapMouseEvent) => {
      if (mode === "erase") {
        const hit = map.queryRenderedFeatures(e.point, { layers: ["manchas-area"] })[0];
        if (hit) { const k = Number(hit.properties.k); change((d) => (d.spots.some((s) => idOf(s) === k) ? { ...d, spots: d.spots.filter((s) => idOf(s) !== k) } : d)); }
        return;
      }
      const prev = draftRef.current[draftRef.current.length - 1];
      if (prev) { const b = map.project(prev); if (Math.hypot(b.x - e.point.x, b.y - e.point.y) < 4) return; } // 2º clique de um duplo clique
      const first = draftRef.current[0];
      if (first && draftRef.current.length >= 3) {
        const a = map.project(first);
        if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 12) return finish();
      }
      setDraft((p) => [...p, [Number(e.lngLat.lng.toFixed(8)), Number(e.lngLat.lat.toFixed(8))]]);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setDraft([]); setMode(null); }
      if (e.key === "Enter" && mode !== "erase") { e.preventDefault(); finish(); }
      if (e.key === "Backspace" && mode !== "erase" && !(e.target instanceof HTMLInputElement)) setDraft((p) => p.slice(0, -1));
    };
    map.doubleClickZoom.disable();
    map.getCanvas().style.cursor = mode === "erase" ? "pointer" : "crosshair";
    const onDouble = () => { if (mode !== "erase") finish(); };
    map.on("click", onClick);
    map.on("dblclick", onDouble);
    window.addEventListener("keydown", onKey);
    return () => {
      map.off("click", onClick);
      map.off("dblclick", onDouble);
      window.removeEventListener("keydown", onKey);
      map.doubleClickZoom.enable();
      map.getCanvas().style.cursor = "";
    };
  }, [mode, ready, change, finish, idOf]);

  const toggle = (m: Exclude<Mode, null>) => { setDraft([]); setMessage(null); setMode((cur) => (cur === m ? null : m)); };

  // ------------------------------------------------------------------ busca automática
  useEffect(() => window.aeromi?.onSpotProgress?.((p) => { if (p.projectId === projectId) setDetecting((v) => (v === null ? v : p.percent)); }), [projectId]);
  const detect = async () => {
    if (!window.aeromi) return setMessage({ severity: "info", title: "Busca no programa", text: "A busca automática roda no programa Aeromi, no computador que tem o mapa. Aqui você pode desenhar as manchas." });
    setMode(null); setDraft([]); setMessage(null); setDetecting(0);
    const r = await window.aeromi.detectSpots(projectId, { boundary: drawing.boundary, sensitivity, min_area_m2: minValue, margin_m: marginValue });
    setDetecting(null);
    if (!r.ok || !r.result) return setMessage({ severity: "danger", title: "A busca não terminou", text: r.error ?? "Não consegui procurar as manchas." });
    const { features, stats } = r.result;
    change((d) => ({
      boundary: d.boundary, mapped_m2: stats.mapped_m2,
      spots: [...features.map((f) => ({ rings: f.geometry.coordinates, source: "auto" as const })), ...d.spots.filter((s) => s.source === "manual")],
    }));
    setMessage(stats.left_out
      ? { severity: "warning", title: "Muitas manchas", text: `Ficaram as ${num(stats.spots)} maiores; ${num(stats.left_out)} menores (${num(stats.left_out_m2)} m²) ficaram de fora. Aumente “Menor mancha” ou desenhe um talhão menor.` }
      : { severity: "info", title: stats.spots ? "Busca concluída" : "Nenhuma mancha verde encontrada", text: stats.spots ? `${num(stats.spots)} manchas. Confira no mapa e apague o que não for para pulverizar (árvores, por exemplo). Detalhe da busca: ${num(stats.resolution_m * 100, 0)} cm.` : "Tente sensibilidade alta ou uma menor mancha mínima." });
  };

  // ------------------------------------------------------------------ exportação
  const exportDrone = async () => {
    setExporting(true); setMessage(null);
    try {
      if (!(await save())) return;
      if (!local) { window.location.assign(`/api/spray/${projectId}`); return; }
      if (!window.aeromi) return setMessage({ severity: "danger", title: "Abra pelo programa", text: "A gravação no cartão é feita pelo programa Aeromi." });
      const r = await window.aeromi.exportSpray(projectId);
      if (r.canceled) return;
      setMessage(r.ok
        ? { severity: "info", title: "Arquivos gravados", text: `${r.count} arquivos em ${r.folder}. Antes de pulverizar, importe no controle sem calda e confira a posição de um ponto conhecido (veja LEIA-ME.txt).` }
        : { severity: "danger", title: "Não consegui gravar", text: r.error ?? "Escolha outro destino." });
    } finally {
      setExporting(false);
    }
  };

  const tool = (m: Exclude<Mode, null>, label: string, Icon: typeof PenLine) => (
    <button type="button" onClick={() => toggle(m)} aria-pressed={mode === m} aria-label={label} title={label} disabled={detecting !== null}
      className={cn(buttonStyles({ variant: "secondary", size: "sm" }), "justify-start", mode === m && "border-brand bg-brand-subtle text-brand-subtle-fg")}>
      {mode === m ? <Check size={16} aria-hidden /> : <Icon size={16} aria-hidden />}<span className="hidden sm:inline">{label}</span>
    </button>
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
      <div className="relative h-[max(560px,calc(100vh-270px))] overflow-hidden rounded-md border border-border bg-surface-sunken">
        <div ref={el} className="absolute inset-0" data-testid="spray-map" />
        {mapError && <div role="alert" className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-text-secondary">{mapError}</div>}
        <div className="absolute left-3 top-3 flex flex-row gap-2 rounded-md border border-border bg-surface p-2 shadow-md sm:w-52 sm:flex-col">
          {tool("boundary", drawing.boundary ? "Redesenhar talhão" : "Desenhar talhão", Pentagon)}
          {tool("spot", "Desenhar mancha", PenLine)}
          {tool("erase", "Apagar mancha", Eraser)}
          <Button size="sm" variant="ghost" className="justify-start" aria-label="Desfazer" title="Desfazer" onClick={undo} disabled={!history.length || detecting !== null}><Undo2 size={16} aria-hidden /><span className="hidden sm:inline">Desfazer</span></Button>
          {drawing.boundary && <Button size="sm" variant="ghost" className="justify-start" aria-label="Tirar o talhão" title="Tirar o talhão" onClick={() => change((d) => ({ ...d, boundary: null }))}><X size={16} aria-hidden /><span className="hidden sm:inline">Tirar o talhão</span></Button>}
          <p className="hidden px-1 text-xs text-text-muted sm:block">
            <span className="block">- - - limite do talhão</span>
            <span className="flex items-center gap-1"><span aria-hidden className="inline-block h-3 w-3 border-2 border-map-spray bg-map-spray-fill" />área a pulverizar</span>
          </p>
        </div>
        {message && ( // sobre o mapa: aparece mesmo com a coluna rolada
          <div className="absolute left-3 right-14 top-16 rounded-sm bg-surface shadow-md sm:left-60 sm:top-3">
            <Notice severity={message.severity} title={message.title}
              actions={<Button size="sm" variant="ghost" onClick={() => setMessage(null)}>Fechar aviso</Button>}>{message.text}</Notice>
          </div>
        )}
        {mode && (
          <div role="status" className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-md">
            <span>{mode === "erase" ? "Clique numa mancha para apagá-la." : `Clique em volta ${mode === "boundary" ? "do talhão" : "da mancha"} (${num(draft.length)} pontos).`}</span>
            {mode !== "erase" && <>
              <Button size="sm" onClick={finish} disabled={draft.length < 3}>Fechar área</Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft((p) => p.slice(0, -1))} disabled={!draft.length}>Desfazer ponto</Button>
            </>}
            <Button size="sm" variant="ghost" onClick={() => { setDraft([]); setMode(null); }}>Encerrar</Button>
          </div>
        )}
      </div>

      {/* painel da altura do mapa: os passos rolam e o botão de exportar fica sempre à vista */}
      <div className="flex flex-col lg:h-[max(560px,calc(100vh-270px))]">
        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:overflow-y-auto">
        <Card className="p-4">
          <h3 className="mb-3 text-lg font-semibold">1. Procurar manchas</h3>
          <div className="grid grid-cols-[1fr_120px] items-center gap-2 text-sm">
            <label htmlFor="sp-sens" className="text-text-secondary">Sensibilidade</label>
            <Select id="sp-sens" value={sensitivity} onChange={(e) => setSensitivity(e.target.value as Sensitivity)}><option value="baixa">Baixa</option><option value="media">Média</option><option value="alta">Alta</option></Select>
            <label htmlFor="sp-min" className="text-text-secondary">Menor mancha (m²)</label>
            <Input id="sp-min" inputMode="decimal" className="num" value={minArea} onChange={(e) => setMinArea(e.target.value)} />
            <label htmlFor="sp-margin" className="text-text-secondary">Margem em volta (m)</label>
            <Input id="sp-margin" inputMode="decimal" className="num" value={margin} onChange={(e) => setMargin(e.target.value)} />
          </div>
          {!paramsOk && <p role="alert" className="mt-2 text-xs text-danger">Use menor mancha de 0 a 10000 m² e margem de 0 a 20 m.</p>}
          {detecting === null
            ? <Button className="mt-3" onClick={detect} disabled={!paramsOk || !canDetect}><Search size={16} aria-hidden />Procurar manchas verdes</Button>
            : <div className="mt-3"><ProgressBar percent={detecting} label="Busca das manchas" /></div>}
          <p className="mt-2 text-xs text-text-muted">
            {canDetect ? "Funciona em solo exposto (dessecação, pousio, antes do plantio). Dentro da lavoura, desenhe as manchas. A busca substitui as manchas automáticas; as desenhadas ficam."
              : local ? "Para a busca automática, gere o mapa em alta resolução na aba Mapa." : "A busca automática roda no programa Aeromi. Aqui, desenhe as manchas no mapa."}
          </p>
        </Card>

        <Card className="p-4">
          <h3 className="mb-3 text-lg font-semibold">2. Taxa fixa e resumo</h3>
          <div className="grid grid-cols-[1fr_120px] items-center gap-2 text-sm">
            <label htmlFor="sp-rate" className="text-text-secondary">Volume de calda (L/ha)</label>
            <Input id="sp-rate" inputMode="decimal" className="num" value={rate} onChange={(e) => setRate(e.target.value)} aria-invalid={!rateOk} />
          </div>
          {!rateOk && <p role="alert" className="mt-2 text-xs text-danger">Informe a taxa entre 0,1 e 200 L/ha.</p>}
          <div className="num mt-3 border-t border-border pt-3 text-3xl font-semibold" data-testid="spray-area">{num(summary.spots_m2 / 10000, 2)} ha</div>
          <p className="text-xs text-text-muted">a pulverizar em {num(summary.count)} {summary.count === 1 ? "mancha" : "manchas"}
            {summary.share != null && summary.field_m2 ? ` · ${num(100 * summary.share, 0)}% ${drawing.boundary ? "do talhão" : "da área mapeada"} (${num(summary.field_m2 / 10000, 2)} ha)` : ""}</p>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1 text-sm">
            <dt className="text-text-secondary">Calda nas manchas</dt><dd className="num">{rateOk ? `${num(summary.spot_liters, 1)} L` : "—"}</dd>
            {summary.field_liters != null && <><dt className="text-text-secondary">Calda na área toda</dt><dd className="num">{rateOk ? `${num(summary.field_liters, 1)} L` : "—"}</dd></>}
            {summary.saving != null && summary.count > 0 && <><dt className="text-text-secondary">Economia estimada</dt><dd className="num text-brand">{num(100 * summary.saving, 0)}%</dd></>}
          </dl>
        </Card>

        {overlaps > 0 && <Notice severity="warning" title="Manchas sobrepostas">{num(overlaps)} desenhada{overlaps > 1 ? "s passam" : " passa"} por cima de outra. A área comum conta duas vezes e pode receber calda dobrada.</Notice>}

        </div>
        <div className="flex flex-col gap-2 pt-3">
        <Button variant="primary" onClick={exportDrone} disabled={!summary.count || !rateOk || exporting || detecting !== null}><Download size={16} aria-hidden />Exportar para o drone</Button>
        <p className="text-xs text-text-muted">{local ? "Grava no cartão SD" : "Baixa um ZIP com"}: Shapefile (pasta DJI), KML, GeoJSON e planilha de resumo.</p>
        <p role="status" className="text-xs text-text-muted">{saveState === "saving" ? "Salvando…" : saveState === "error" ? "Não salvo" : "Salvo neste projeto"}</p>
        </div>
      </div>
    </div>
  );
}
