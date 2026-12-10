"use client";
import { useEffect, useRef, useState } from "react";
import { addBaseLayers, cssVar, type BaseMap } from "@/lib/map-base";
import { closeRing } from "@/lib/spray";
import type { LngLat, Spot } from "@/lib/types";

const polygon = (rings: LngLat[][]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "Polygon" as const, coordinates: rings.map(closeRing) } });

/** Mapa de leitura do painel: ortomosaico, talhão e manchas do projeto em destaque. */
export function FieldMap({ boundary, spots, ...base }: BaseMap & { boundary: LngLat[] | null; spots: Spot[] }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drawing = useRef({ boundary, spots });
  drawing.current = { boundary, spots };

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
          scrollZoom: false, // a roda do mouse rola o painel
        });
        mapRef.current = map;
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
        map.addControl(new maplibre.FullscreenControl(), "top-right");
        map.on("load", () => {
          let bounds: [[number, number], [number, number]] | null = null;
          const extend = (lon: number, lat: number) => { bounds = bounds ? [[Math.min(bounds[0][0], lon), Math.min(bounds[0][1], lat)], [Math.max(bounds[1][0], lon), Math.max(bounds[1][1], lat)]] : [[lon, lat], [lon, lat]]; };
          addBaseLayers(map, base, extend);
          for (const id of ["manchas", "talhao"]) map.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: [] }, tolerance: 0.1 });
          map.addLayer({ id: "manchas-area", type: "fill", source: "manchas", paint: { "fill-color": cssVar("--map-spray-fill") } });
          map.addLayer({ id: "manchas-borda", type: "line", source: "manchas", paint: { "line-color": cssVar("--map-spray"), "line-width": 1.5 } });
          map.addLayer({ id: "talhao", type: "line", source: "talhao", paint: { "line-color": cssVar("--map-boundary"), "line-width": 2.5, "line-dasharray": [3, 2] } });
          const field = drawing.current.boundary;
          if (field) { bounds = null; field.forEach(([lon, lat]) => extend(lon, lat)); }
          if (bounds) map.fitBounds(bounds, { padding: 24, animate: false });
          setReady(true);
        });
        map.on("error", () => setError("Não foi possível carregar o mapa."));
      } catch {
        setError("Não consegui iniciar o mapa (WebGL indisponível).");
      }
    })();
    return () => { cancelled = true; setReady(false); mapRef.current?.remove(); mapRef.current = null; };
  }, [base.imageUrl?.split("?")[0], base.tiles?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  const key = `${spots.length}:${boundary?.length ?? 0}`;
  useEffect(() => {
    if (!ready) return;
    const set = (id: string, features: unknown[]) => (mapRef.current?.getSource(id) as import("maplibre-gl").GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: features as never });
    set("manchas", drawing.current.spots.map((s) => polygon(s.rings)));
    set("talhao", drawing.current.boundary ? [polygon([drawing.current.boundary])] : []);
  }, [ready, key]);

  return (
    <div className="relative h-full min-h-[inherit] overflow-hidden rounded-md bg-surface-sunken">
      <div ref={el} className="absolute inset-0" data-testid="field-map" />
      {error && <div role="alert" className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-text-secondary">{error}</div>}
      {(spots.length > 0 || boundary) && (
        <div className="absolute bottom-3 left-3 flex flex-wrap gap-3 rounded-sm bg-surface px-3 py-1.5 text-xs font-medium shadow-md">
          {spots.length > 0 && <span className="flex items-center gap-1"><span aria-hidden className="inline-block h-3 w-3 border-2 border-map-spray bg-map-spray-fill" />A pulverizar</span>}
          {boundary && <span>- - - Talhão</span>}
        </div>
      )}
    </div>
  );
}
