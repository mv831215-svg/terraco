import { NextRequest, NextResponse } from "next/server";
import { getFile, putFile, verifySignature } from "@/lib/server/storage";
import { mutate } from "@/lib/server/db";

export const dynamic = "force-dynamic";
const TYPES: Record<string, string> = { json: "application/json", geojson: "application/geo+json", webp: "image/webp", png: "image/png", pdf: "application/pdf", tif: "image/tiff" };

// Storage privado: só URL assinada de curta duração (GET para baixar, PUT para o agente enviar).
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const q = req.nextUrl.searchParams;
  if (!verifySignature("GET", id, q.get("e"), q.get("s"))) return NextResponse.json({ error: "Link vencido ou inválido." }, { status: 403 });
  const data = getFile(id);
  if (!data) return NextResponse.json({ error: "Arquivo não encontrado." }, { status: 404 });
  const name = q.get("n") ?? "";
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  const headers: Record<string, string> = { "Content-Type": TYPES[ext] ?? "application/octet-stream", "Cache-Control": "private, max-age=60" };
  if (name) headers["Content-Disposition"] = `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"`;
  return new NextResponse(new Uint8Array(data), { headers });
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const q = req.nextUrl.searchParams;
  if (!verifySignature("PUT", id, q.get("e"), q.get("s"))) return NextResponse.json({ error: "Link vencido ou inválido." }, { status: 403 });
  const data = Buffer.from(await req.arrayBuffer());
  putFile(id, data);
  const found = mutate((db) => {
    const o = db.outputs.find((x) => x.id === id);
    if (o) { o.storage_path = id; o.size_bytes = o.size_bytes ?? data.length; }
    return Boolean(o);
  });
  return found ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Arquivo desconhecido." }, { status: 404 });
}
