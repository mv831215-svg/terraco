import "server-only";
import fs from "node:fs";
import { read } from "./db";

// Mapa em alta resolução do programa instalado: lê o arquivo MBTiles que a exportação deixou neste computador.
interface Db { prepare(sql: string): { get(...args: number[]): unknown; all(): unknown[] }; close(): void }
export interface TileSet { url: string; bounds: [number, number, number, number]; minzoom: number; maxzoom: number }

function open(file: string): Db {
  // pelo getBuiltinModule o empacotador do Next não tenta incluir o node:sqlite
  const { DatabaseSync } = (process as unknown as { getBuiltinModule(id: string): { DatabaseSync: new (f: string, o: { readOnly: boolean }) => Db } }).getBuiltinModule("node:sqlite");
  return new DatabaseSync(file, { readOnly: true });
}

/** Abre, usa e fecha: o arquivo não fica preso quando o projeto é reprocessado. */
function using<T>(file: string, fn: (db: Db) => T): T | null {
  try {
    const db = open(file);
    try { return fn(db); } finally { db.close(); }
  } catch {
    return null;
  }
}

function tilesOutput(orgId: string, projectId: string) {
  const output = read((db) => db.outputs.find((o) => o.org_id === orgId && o.project_id === projectId && o.type === "map_tiles"));
  return output?.local_path?.endsWith(".mbtiles") && fs.existsSync(output.local_path) ? { file: output.local_path, version: (output.sha256 ?? "").slice(0, 12) } : null;
}

export function tileSet(orgId: string, projectId: string): TileSet | null {
  const found = tilesOutput(orgId, projectId);
  if (!found) return null;
  return using(found.file, (db) => {
    const meta = db.prepare("SELECT value FROM metadata WHERE name = 'bounds'").get() as { value: string } | undefined;
    const zoom = db.prepare("SELECT MIN(zoom_level) AS a, MAX(zoom_level) AS b FROM tiles").all()[0] as { a: number | null; b: number | null };
    const bounds = meta?.value.split(",").map(Number);
    if (!bounds || bounds.length !== 4 || bounds.some((v) => !Number.isFinite(v)) || zoom.a == null || zoom.b == null) return null;
    return { url: `/api/tiles/${projectId}/{z}/{x}/{y}?v=${found.version}`, bounds: bounds as [number, number, number, number], minzoom: Number(zoom.a), maxzoom: Number(zoom.b) };
  });
}

/** Bloco no endereço XYZ (o MBTiles conta as linhas de baixo para cima). null quando não existe. */
export function readTile(orgId: string, projectId: string, z: number, x: number, y: number): { data: Uint8Array | null } | null {
  const found = tilesOutput(orgId, projectId);
  if (!found) return null;
  return using(found.file, (db) => {
    const row = db.prepare("SELECT tile_data AS d FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?").get(z, x, 2 ** z - 1 - y) as { d: Uint8Array } | undefined;
    return { data: row?.d ?? null };
  });
}
