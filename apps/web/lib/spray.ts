// Aplicação localizada em taxa fixa: contas das manchas e arquivos para o drone agrícola (Shapefile, KML, GeoJSON, CSV).
// Funções puras, usadas no navegador (resumo) e no servidor (exportação). Coordenadas em lon/lat WGS 84.
import type { LngLat, Spot, SprayPlan } from "./types";

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Área com sinal (m²) numa projeção local: positiva quando o anel é anti-horário. */
function signedArea(ring: LngLat[]): number {
  if (ring.length < 3) return 0;
  const lat0 = rad(ring[0][1]);
  const [lo0, la0] = ring[0];
  const xy = ring.map(([lo, la]) => [R * rad(lo - lo0) * Math.cos(lat0), R * rad(la - la0)]);
  let s = 0;
  for (let i = 0; i < xy.length; i++) { const [x1, y1] = xy[i], [x2, y2] = xy[(i + 1) % xy.length]; s += x1 * y2 - x2 * y1; }
  return s / 2;
}
export const ringArea = (ring: LngLat[]) => Math.abs(signedArea(ring));
export const spotArea = (spot: Spot) => Math.max(0, spot.rings.reduce((s, r, i) => s + (i ? -1 : 1) * ringArea(r), 0));

export const closeRing = (ring: LngLat[]): LngLat[] => {
  const [a, b] = [ring[0], ring[ring.length - 1]];
  return a && b && (a[0] !== b[0] || a[1] !== b[1]) ? [...ring, a] : ring;
};
const openRing = (ring: LngLat[]) => (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring);

/** As linhas do desenho se cruzam? Um polígono assim não é aceito pelo controle do drone. */
export function selfIntersects(ring: LngLat[]): boolean {
  const p = openRing(ring);
  const n = p.length;
  const side = (a: LngLat, b: LngLat, c: LngLat) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // lados vizinhos
      const [a, b, c, d] = [p[i], p[(i + 1) % n], p[j], p[(j + 1) % n]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

export function pointInRing([x, y]: LngLat, ring: LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const insideSpot = (p: LngLat, s: Spot) => pointInRing(p, s.rings[0]) && !s.rings.slice(1).some((h) => pointInRing(p, h));

/** Quantas manchas desenhadas à mão passam por cima de outra (a área sobreposta seria pulverizada e contada duas vezes). */
export function overlapping(spots: Spot[]): number {
  const box = spots.map((s) => s.rings[0].reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]));
  let count = 0;
  spots.forEach((s, i) => {
    if (s.source !== "manual") return;
    const hit = spots.some((o, j) => {
      if (i === j || box[i][0] > box[j][2] || box[j][0] > box[i][2] || box[i][1] > box[j][3] || box[j][1] > box[i][3]) return false;
      return s.rings[0].some((p) => insideSpot(p, o)) || o.rings[0].some((p) => insideSpot(p, s));
    });
    if (hit) count++;
  });
  return count;
}

export interface SpraySummary {
  count: number; spots_m2: number; field_m2: number | null; share: number | null;
  spot_liters: number; field_liters: number | null; saving: number | null;
}
/** A área de referência é o talhão desenhado; sem talhão, a área mapeada que a busca examinou. */
export function summarize(plan: Pick<SprayPlan, "boundary" | "spots" | "rate_l_ha" | "mapped_m2">): SpraySummary {
  const spots_m2 = plan.spots.reduce((s, x) => s + spotArea(x), 0);
  const field_m2 = plan.boundary ? ringArea(plan.boundary) : plan.mapped_m2;
  const share = field_m2 && field_m2 > 0 ? Math.min(1, spots_m2 / field_m2) : null;
  const liters = (m2: number) => (m2 / 10000) * plan.rate_l_ha;
  return { count: plan.spots.length, spots_m2, field_m2: field_m2 || null, share, spot_liters: liters(spots_m2), field_liters: field_m2 ? liters(field_m2) : null, saving: share == null ? null : 1 - share };
}

// --------------------------------------------------------------------------------------------
// Shapefile de polígonos (ESRI), um registro por mancha
const WGS84_PRJ = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
type DbfField = { name: string; type: "N" | "C"; length: number; decimals?: number };
export type DbfRow = Array<string | number>;

const ascii = (s: string) => new TextEncoder().encode(s.normalize("NFKD").replace(/[^\x20-\x7e]/g, ""));
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** No Shapefile o contorno é horário e o buraco anti-horário (o contrário do GeoJSON). */
function shpRings(rings: LngLat[][]): LngLat[][] {
  return rings.map((r, i) => {
    const ring = closeRing(r);
    const clockwise = signedArea(openRing(ring)) < 0;
    return clockwise === (i === 0) ? ring : [...ring].reverse();
  });
}

export function shapefile(polygons: LngLat[][][], fields: DbfField[], rows: DbfRow[], date = new Date()) {
  const bbox = (pts: LngLat[]) => pts.reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const records = polygons.map((polygon) => {
    const rings = shpRings(polygon);
    const points = rings.flat();
    const buf = new Uint8Array(44 + 4 * rings.length + 16 * points.length);
    const v = new DataView(buf.buffer);
    v.setInt32(0, 5, true); // Polygon
    bbox(points).forEach((n, i) => v.setFloat64(4 + 8 * i, n, true));
    v.setInt32(36, rings.length, true);
    v.setInt32(40, points.length, true);
    let start = 0;
    rings.forEach((r, i) => { v.setInt32(44 + 4 * i, start, true); start += r.length; });
    points.forEach(([x, y], i) => { v.setFloat64(44 + 4 * rings.length + 16 * i, x, true); v.setFloat64(52 + 4 * rings.length + 16 * i, y, true); });
    return buf;
  });
  const all = bbox(polygons.flatMap((p) => p[0]));
  const header = (bytes: number) => {
    const h = new Uint8Array(100);
    const v = new DataView(h.buffer);
    v.setInt32(0, 9994);
    v.setInt32(24, bytes / 2);
    v.setInt32(28, 1000, true);
    v.setInt32(32, 5, true);
    all.forEach((n, i) => v.setFloat64(36 + 8 * i, n, true));
    return h;
  };
  const body: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let offset = 50; // em palavras de 16 bits
  records.forEach((r, i) => {
    const pair = (a: number, b: number) => { const x = new Uint8Array(8); const v = new DataView(x.buffer); v.setInt32(0, a); v.setInt32(4, b); return x; };
    body.push(pair(i + 1, r.length / 2), r);
    index.push(pair(offset, r.length / 2));
    offset += 4 + r.length / 2;
  });
  const shpBody = concat(body);
  const shxBody = concat(index);

  const recordSize = 1 + fields.reduce((s, f) => s + f.length, 0);
  const head = new Uint8Array(32 + 32 * fields.length + 1);
  const hv = new DataView(head.buffer);
  head.set([3, date.getFullYear() - 1900, date.getMonth() + 1, date.getDate()]);
  hv.setUint32(4, rows.length, true);
  hv.setUint16(8, head.length, true);
  hv.setUint16(10, recordSize, true);
  fields.forEach((f, i) => {
    const o = 32 + 32 * i;
    head.set(ascii(f.name).slice(0, 10), o);
    head[o + 11] = f.type.charCodeAt(0);
    head[o + 16] = f.length;
    head[o + 17] = f.decimals ?? 0;
  });
  head[head.length - 1] = 0x0d;
  const data = rows.map((row) => ascii(" " + fields.map((f, i) => (f.type === "N"
    ? Number(row[i]).toFixed(f.decimals ?? 0).slice(0, f.length).padStart(f.length)
    : String(row[i]).slice(0, f.length).padEnd(f.length))).join("")));

  return {
    shp: concat([header(100 + shpBody.length), shpBody]),
    shx: concat([header(100 + shxBody.length), shxBody]),
    dbf: concat([head, ...data, new Uint8Array([0x1a])]),
    prj: ascii(WGS84_PRJ),
  };
}

// --------------------------------------------------------------------------------------------
// Arquivos de exportação
const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
const coords = (ring: LngLat[]) => closeRing(ring).map(([lo, la]) => `${lo},${la},0`).join(" ");

export function toKml(name: string, plan: Pick<SprayPlan, "boundary" | "spots" | "rate_l_ha">): string {
  // no KML a cor é aabbggrr
  const polygon = (rings: LngLat[][]) => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coords(rings[0])}</coordinates></LinearRing></outerBoundaryIs>${rings.slice(1).map((r) => `<innerBoundaryIs><LinearRing><coordinates>${coords(r)}</coordinates></LinearRing></innerBoundaryIs>`).join("")}</Polygon>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(name)}</name>
<Style id="mancha"><LineStyle><color>ffd84fff</color><width>2</width></LineStyle><PolyStyle><color>66d84fff</color></PolyStyle></Style>
<Style id="talhao"><LineStyle><color>ffffffff</color><width>2</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>
${plan.boundary ? `<Placemark><name>Talhao</name><styleUrl>#talhao</styleUrl>${polygon([plan.boundary])}</Placemark>\n` : ""}<Folder><name>Manchas (${plan.rate_l_ha} L/ha)</name>
${plan.spots.map((s, i) => `<Placemark><name>Mancha ${i + 1}</name><styleUrl>#mancha</styleUrl>${polygon(s.rings)}</Placemark>`).join("\n")}
</Folder></Document></kml>
`;
}

export function toGeoJson(plan: Pick<SprayPlan, "boundary" | "spots" | "rate_l_ha">) {
  const oriented = (rings: LngLat[][]) => rings.map((r, i) => { const ring = closeRing(r); return (signedArea(openRing(ring)) > 0) === (i === 0) ? ring : [...ring].reverse(); });
  return {
    type: "FeatureCollection" as const,
    features: [
      ...(plan.boundary ? [{ type: "Feature" as const, properties: { tipo: "talhao" }, geometry: { type: "Polygon" as const, coordinates: oriented([plan.boundary]) } }] : []),
      ...plan.spots.map((s, i) => ({
        type: "Feature" as const,
        properties: { tipo: "mancha", id: i + 1, area_m2: Number(spotArea(s).toFixed(2)), taxa_l_ha: plan.rate_l_ha, origem: s.source },
        geometry: { type: "Polygon" as const, coordinates: oriented(s.rings) },
      })),
    ],
  };
}

const br = (n: number, d: number) => n.toFixed(d).replace(".", ",");

export function toCsv(plan: Pick<SprayPlan, "boundary" | "spots" | "rate_l_ha" | "mapped_m2">): string {
  const s = summarize(plan);
  const lines = ["mancha;area_m2;calda_l;origem;latitude;longitude"];
  plan.spots.forEach((spot, i) => {
    const a = spotArea(spot);
    const ring = openRing(spot.rings[0]);
    const [lon, lat] = ring.reduce(([x, y], p) => [x + p[0] / ring.length, y + p[1] / ring.length], [0, 0]);
    lines.push(`${i + 1};${br(a, 2)};${br((a / 10000) * plan.rate_l_ha, 3)};${spot.source === "auto" ? "automática" : "desenhada"};${br(lat, 7)};${br(lon, 7)}`);
  });
  lines.push("", `total_manchas;${br(s.spots_m2, 2)};${br(s.spot_liters, 2)}`);
  if (s.field_m2) lines.push(`area_de_referencia;${br(s.field_m2, 2)};${br(s.field_liters!, 2)}`);
  lines.push(`taxa_fixa_l_ha;${br(plan.rate_l_ha, 2)}`);
  return "﻿" + lines.join("\r\n") + "\r\n"; // BOM: o Excel abre com os acentos certos
}

export const safeName = (s: string) => s.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/[^A-Za-z0-9-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20) || "projeto";
const two = (n: number) => String(n).padStart(2, "0");
export const stamp = (d: Date) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;

export interface ExportFile { path: string; data: Uint8Array }

/** Tudo o que vai para o cartão SD. Os nomes levam data e hora: uma exportação nunca substitui outra. */
export function exportFiles(projectName: string, plan: SprayPlan, now = new Date()): ExportFile[] {
  const name = safeName(projectName);
  const mark = stamp(now);
  const shp = (suffix: string, parts: ReturnType<typeof shapefile>) =>
    (["shp", "shx", "dbf", "prj"] as const).map((ext) => ({ path: `DJI/ShapeFile/${name}_${suffix}_${mark}.${ext}`, data: parts[ext] }));
  const spots = shapefile(
    plan.spots.map((s) => s.rings),
    [{ name: "ID", type: "N", length: 6 }, { name: "AREA_M2", type: "N", length: 12, decimals: 2 }, { name: "TAXA_L_HA", type: "N", length: 8, decimals: 2 }, { name: "CALDA_L", type: "N", length: 10, decimals: 3 }],
    plan.spots.map((s, i) => { const a = spotArea(s); return [i + 1, a, plan.rate_l_ha, (a / 10000) * plan.rate_l_ha]; }),
    now,
  );
  const folder = `Aeromi_${name}_${mark}`;
  const text = (file: string, content: string): ExportFile => ({ path: `${folder}/${file}`, data: new TextEncoder().encode(content) });
  return [
    ...shp("manchas", spots),
    ...(plan.boundary ? shp("talhao", shapefile([[plan.boundary]], [{ name: "NOME", type: "C", length: 20 }], [["Talhao"]], now)) : []),
    text(`${name}_manchas.kml`, toKml(`${projectName} - aplicacao localizada`, plan)),
    text(`${name}_manchas.geojson`, JSON.stringify(toGeoJson(plan))),
    text(`${name}_resumo.csv`, toCsv(plan)),
    text("LEIA-ME.txt", readme(projectName, plan, mark)),
  ];
}

function readme(projectName: string, plan: SprayPlan, mark: string): string {
  const s = summarize(plan);
  return "﻿" + [
    `Aeromi — aplicação localizada em taxa fixa`,
    `Projeto: ${projectName}   (exportação ${mark})`,
    `Manchas: ${s.count}   Área a pulverizar: ${br(s.spots_m2 / 10000, 3)} ha   Taxa: ${br(plan.rate_l_ha, 1)} L/ha   Calda: ${br(s.spot_liters, 1)} L`,
    "",
    "ARQUIVOS",
    "- DJI\\ShapeFile\\*_manchas_*: Shapefile de polígonos (WGS 84) para o controle DJI Agras.",
    "- DJI\\ShapeFile\\*_talhao_*: limite do talhão (quando foi desenhado).",
    "- *.kml: para outros drones e para conferir no Google Earth. *.geojson: para QGIS e outros programas.",
    "- *_resumo.csv: área e calda de cada mancha (abre no Excel).",
    "",
    "NO CONTROLE DJI AGRAS",
    "1. Coloque o cartão no controle, abra o ícone do cartão SD, escolha Shapefile, selecione o arquivo e importe.",
    "2. Ajuste a taxa no controle: a taxa gravada aqui é informativa.",
    "",
    "CONFIRA ANTES DE PULVERIZAR",
    "- Este arquivo ainda não foi testado num controle de drone pelo Aeromi. Faça a primeira importação sem calda.",
    "- Vários polígonos num só arquivo: a importação em sequência é anunciada para modelos recentes (T25, T50, T70P, T100);",
    "  em modelos anteriores confira como o controle mostra as manchas.",
    "- Posição: sem RTK ou pontos de controle no voo de mapeamento, o mapa pode estar deslocado alguns metros.",
    "  Compare um ponto fácil de reconhecer (canto, poste) no controle antes de aplicar e aumente a margem se preciso.",
    "- A busca automática separa verde de solo; ela não distingue planta daninha de cultura. Revise as manchas no mapa.",
    "",
  ].join("\r\n");
}

// --------------------------------------------------------------------------------------------
// ZIP sem compressão (download pelo site; no programa os arquivos são gravados direto)
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: ExportFile[], date = new Date()): Uint8Array {
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.path);
    const crc = crc32(f.data);
    const record = (signature: number, size: number, extra: (v: DataView) => void, at: number) => {
      const buf = new Uint8Array(size + name.length);
      const v = new DataView(buf.buffer);
      v.setUint32(0, signature, true);
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, 0x0800, true); // nomes em UTF-8
      v.setUint16(at + 6, dosTime, true);
      v.setUint16(at + 8, dosDate, true);
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, f.data.length, true);
      v.setUint32(at + 18, f.data.length, true);
      v.setUint16(at + 22, name.length, true);
      extra(v);
      buf.set(name, size);
      return buf;
    };
    const local = record(0x04034b50, 30, () => {}, 4);
    central.push(record(0x02014b50, 46, (v) => { v.setUint16(4, 20, true); v.setUint32(42, offset, true); }, 6));
    locals.push(local, f.data);
    offset += local.length + f.data.length;
  }
  const dir = concat(central);
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, files.length, true);
  v.setUint16(10, files.length, true);
  v.setUint32(12, dir.length, true);
  v.setUint32(16, offset, true);
  return concat([...locals, dir, end]);
}
