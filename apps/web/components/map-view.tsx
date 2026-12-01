"use client";
import { useEffect, useRef, useState } from "react";
import { Ruler } from "@/components/ui/icons";
import { Button } from "@/components/ui/button";
import { num } from "@/lib/format";

export interface MapProps {
  geojsonUrl?: string | null;
  imageUrl?: string | null;
  imageCorners?: [number, number][] | null; // [lon,lat] TL, TR, BR, BL
  controls?: boolean;
  /** Blocos em alta resolução (programa instalado). */
  tiles?: { url: string; bounds: [number, number, number, number]; minzoom: number; maxzoom: number } | null;
  height?: number | string;
}
type Layer = "ortho" | "contours" | "compare";

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Mapa MapLibre: ortomosaico (prévia), curvas mestras/intermediárias (cores dos tokens), brutas tracejadas no "Comparar" e medição. */
export function MapView({ geojsonUrl, imageUrl, imageCorners, tiles, controls = true, height = "100%" }: MapProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ ortho: true, contours: true, compare: false });
  const [measure, setMeasure] = useState(false);
  const [points, setPoints] = useState<[number, number][]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const markers = useRef<import("maplibre-gl").Marker[]>([]);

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
        map.on("load", async () => {
          let bounds: [[number, number], [number, number]] | null = null;
          const extend = (lon: number, lat: number) => { bounds = bounds ? [[Math.min(bounds[0][0], lon), Math.min(bounds[0][1], lat)], [Math.max(bounds[1][0], lon), Math.max(bounds[1][1], lat)]] : [[lon, lat], [lon, lat]]; };
          if (imageUrl && imageCorners?.length === 4) {
            map.addSource("ortho", { type: "image", url: imageUrl, coordinates: imageCorners as [[number, number], [number, number], [number, number], [number, number]] });
            map.addLayer({ id: "ortho", type: "raster", source: "ortho", paint: { "raster-fade-duration": 0 } });
            imageCorners.forEach(([lo, la]) => extend(lo, la));
          }
          if (tiles) { // por cima da prévia, que continua visível quando se afasta além do primeiro nível
            map.addSource("blocos", { type: "raster", tiles: [window.location.origin + tiles.url], // em tela ampliada, pede o nível seguinte para o mapa não amaciar
              tileSize: Math.round(256 / Math.min(2, Math.max(1, window.devicePixelRatio))), bounds: tiles.bounds, minzoom: tiles.minzoom, maxzoom: tiles.maxzoom });
            map.addLayer({ id: "blocos", type: "raster", source: "blocos" });
            extend(tiles.bounds[0], tiles.bounds[1]);
            extend(tiles.bounds[2], tiles.bounds[3]);
          }
          if (geojsonUrl) {
            const gj = await (await fetch(geojsonUrl)).json();
            for (const f of gj.features as Array<{ geometry: { coordinates: [number, number][] }; properties: { tipo: string; elev: number } }>) f.geometry.coordinates.forEach(([lo, la]) => extend(lo, la));
            map.addSource("curvas", { type: "geojson", data: gj });
            map.addLayer({ id: "brutas", type: "line", source: "curvas", filter: ["==", ["get", "tipo"], "BRUTA"], layout: { visibility: "none" }, paint: { "line-color": cssVar("--map-contour-removed"), "line-width": 1, "line-dasharray": [3, 2] } });
            map.addLayer({ id: "intermediarias", type: "line", source: "curvas", filter: ["==", ["get", "tipo"], "INTERMEDIARIA"], paint: { "line-color": cssVar("--map-contour-minor"), "line-width": ["interpolate", ["linear"], ["zoom"], 17, 0.8, 22, 2] } });
            map.addLayer({ id: "mestras", type: "line", source: "curvas", filter: ["==", ["get", "tipo"], "MESTRA"], paint: { "line-color": cssVar("--map-contour-index"), "line-width": ["interpolate", ["linear"], ["zoom"], 17, 1.6, 22, 3.5] } });
            // rótulo de altitude só nas mestras (HTML: não depende de fontes de mapa)
            for (const f of gj.features) {
              if (f.properties.tipo !== "MESTRA") continue;
              const c = f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 4)];
              const node = document.createElement("span");
              node.className = "map-label";
              node.textContent = `${num(f.properties.elev, 0)} m`;
              markers.current.push(new maplibre.Marker({ element: node }).setLngLat(c).addTo(map));
            }
          }
          map.addSource("medicao", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          map.addLayer({ id: "medicao-linha", type: "line", source: "medicao", paint: { "line-color": cssVar("--brand"), "line-width": 2 } });
          map.addLayer({ id: "medicao-pontos", type: "circle", source: "medicao", filter: ["==", "$type", "Point"], paint: { "circle-color": cssVar("--brand"), "circle-radius": 4 } });
          if (bounds) map.fitBounds(bounds, { padding: 32, animate: false });
          // Acompanha a troca de tema claro/escuro sem recriar o mapa.
          const repaint = () => {
            map.setPaintProperty("bg", "background-color", cssVar("--surface-sunken"));
            for (const [id, v] of [["brutas", "--map-contour-removed"], ["intermediarias", "--map-contour-minor"], ["mestras", "--map-contour-index"], ["medicao-linha", "--brand"]] as const) {
              if (map.getLayer(id)) map.setPaintProperty(id, "line-color", cssVar(v));
            }
          };
          const mo = new MutationObserver(repaint);
          mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
          map.once("remove", () => mo.disconnect());
          setReady(true);
        });
        map.on("error", () => setError("Não foi possível carregar o mapa."));
      } catch {
        setError("Seu navegador não conseguiu iniciar o mapa (WebGL indisponível).");
      }
    })();
    return () => { cancelled = true; markers.current.forEach((m) => m.remove()); markers.current = []; mapRef.current?.remove(); mapRef.current = null; };
  }, [geojsonUrl, imageUrl, imageCorners, tiles?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const vis = (id: string, on: boolean) => { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); };
    vis("ortho", layers.ortho); vis("blocos", layers.ortho); vis("mestras", layers.contours); vis("intermediarias", layers.contours); vis("brutas", layers.compare);
  }, [layers, ready]);

  // Medição de distância (e área quando há 3 pontos ou mais)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const onClick = (e: import("maplibre-gl").MapMouseEvent) => { if (measure) setPoints((p) => [...p, [e.lngLat.lng, e.lngLat.lat]]); };
    map.on("click", onClick);
    map.getCanvas().style.cursor = measure ? "crosshair" : "";
    return () => { map.off("click", onClick); };
  }, [measure, ready]);
  useEffect(() => {
    const src = mapRef.current?.getSource("medicao") as import("maplibre-gl").GeoJSONSource | undefined;
    if (!src) return;
    src.setData({ type: "FeatureCollection", features: [
      ...(points.length > 1 ? [{ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: points } }] : []),
      ...points.map((c) => ({ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: c } })),
    ] });
  }, [points]);

  const dist = points.reduce((s, p, i) => (i ? s + haversine(points[i - 1], p) : 0), 0);
  const area = points.length >= 3 ? polygonArea(points) : 0;

  return (
    <div className="relative overflow-hidden rounded-md border border-border bg-surface-sunken" style={{ height }}>
      <div ref={el} className="absolute inset-0" data-testid="map" />
      {error && <div role="alert" className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-text-secondary">{error}</div>}
      {controls && (
        <div className="absolute left-3 top-3 flex flex-col gap-2 rounded-md border border-border bg-surface p-2 shadow-md">
          {([["ortho", "Ortomosaico"], ["contours", "Curvas de nível"], ["compare", "Comparar antes/depois"]] as [Layer, string][]).map(([k, label]) => (
            <label key={k} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers((l) => ({ ...l, [k]: e.target.checked }))} className="h-4 w-4 accent-brand" />
              {label}
            </label>
          ))}
          <Button size="sm" variant={measure ? "primary" : "secondary"} onClick={() => { setMeasure((m) => !m); if (measure) setPoints([]); }} aria-pressed={measure}>
            <Ruler size={16} />{measure ? "Encerrar medição" : "Medir"}
          </Button>
        </div>
      )}
      {measure && (
        <div className="absolute bottom-3 left-3 rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-md" role="status">
          <span className="num">{num(dist, dist < 100 ? 1 : 0)} m</span>
          {area > 0 && <span className="num"> · {num(area, 0)} m² ({num(area / 10000, 2)} ha)</span>}
          {points.length === 0 && <span className="text-text-muted">Clique no mapa para medir.</span>}
          {points.length > 0 && <button type="button" onClick={() => setPoints([])} className="ml-3 text-brand underline">Limpar</button>}
        </div>
      )}
    </div>
  );
}

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;
function haversine([lo1, la1]: [number, number], [lo2, la2]: [number, number]) {
  const a = Math.sin(rad(la2 - la1) / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(rad(lo2 - lo1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function polygonArea(pts: [number, number][]) {
  // projeção equirretangular local: suficiente para áreas de projeto (alguns km)
  const lat0 = rad(pts.reduce((s, p) => s + p[1], 0) / pts.length);
  const xy = pts.map(([lo, la]) => [R * rad(lo) * Math.cos(lat0), R * rad(la)]);
  let s = 0;
  for (let i = 0; i < xy.length; i++) { const [x1, y1] = xy[i], [x2, y2] = xy[(i + 1) % xy.length]; s += x1 * y2 - x2 * y1; }
  return Math.abs(s) / 2;
}
