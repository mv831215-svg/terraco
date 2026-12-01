import { getSession } from "@/lib/server/auth";
import { localMode } from "@/lib/server/local";
import { readTile } from "@/lib/server/tiles";

export const dynamic = "force-dynamic";

// Bloco transparente de 1 px para os vazios em volta do levantamento (um 404 faria o mapa acusar erro).
const EMPTY = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==", "base64");

// Só no programa instalado: o arquivo está neste computador.
export async function GET(_: Request, { params }: { params: Promise<{ project: string; z: string; x: string; y: string }> }) {
  const p = await params;
  const [z, x, y] = [p.z, p.x, p.y].map((v) => (/^\d{1,9}$/.test(v) ? Number(v) : -1));
  const session = localMode() ? await getSession() : null;
  if (!session || z < 0 || z > 26 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return new Response(null, { status: 404 });
  const tile = readTile(session.org.id, p.project, z, x, y);
  if (!tile) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(tile.data ?? EMPTY), {
    headers: { "content-type": tile.data ? "image/webp" : "image/png", "cache-control": "private, max-age=86400" },
  });
}
