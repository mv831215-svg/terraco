// Camadas de fundo comuns aos mapas: prévia do ortomosaico e, no programa instalado, os blocos em alta resolução.
import type { Map as MapLibre } from "maplibre-gl";

export const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export interface BaseMap {
  imageUrl?: string | null;
  imageCorners?: [number, number][] | null; // [lon,lat] TL, TR, BR, BL
  /** Blocos em alta resolução (programa instalado). */
  tiles?: { url: string; bounds: [number, number, number, number]; minzoom: number; maxzoom: number } | null;
}

export function addBaseLayers(map: MapLibre, { imageUrl, imageCorners, tiles }: BaseMap, extend: (lon: number, lat: number) => void) {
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
}
