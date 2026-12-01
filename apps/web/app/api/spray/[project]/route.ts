import { NextRequest, NextResponse } from "next/server";
import { canWrite, getSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { saveSprayPlan, sprayPlan, storedPlan } from "@/lib/server/spray";
import { DomainError } from "@/lib/server/store";
import { exportFiles, safeName, stamp, zip } from "@/lib/spray";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ project: string }> };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

async function access(ctx: Ctx) {
  const s = await getSession();
  if (!s) return null;
  const { project } = await ctx.params;
  const p = read((db) => db.projects.find((x) => x.id === project && x.org_id === s.org.id));
  return p ? { s, p } : null;
}

/** Salva o plano de aplicação (o painel salva sozinho a cada mudança). */
export async function PUT(req: NextRequest, ctx: Ctx) {
  // só JSON: um formulário de outro site não consegue mandar este tipo sem a permissão do navegador
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail("Envie JSON.", 415);
  const a = await access(ctx);
  if (!a) return fail("Projeto não encontrado.", 404);
  if (!canWrite(a.s.role)) return fail("Seu acesso é só de leitura.", 403);
  let body: unknown;
  try { body = await req.json(); } catch { return fail("JSON inválido.", 400); }
  try {
    return NextResponse.json({ ok: true, updated_at: saveSprayPlan(a.s.org.id, a.p.id, body).updated_at });
  } catch (e) {
    if (e instanceof DomainError) return fail(e.message, e.status);
    throw e;
  }
}

/** ?formato=plano: o plano gravado. Sem parâmetro: ZIP dos arquivos (site; no programa eles vão direto para o cartão). */
export async function GET(req: NextRequest, ctx: Ctx) {
  const a = await access(ctx);
  if (!a) return fail("Projeto não encontrado.", 404);
  if (req.nextUrl.searchParams.get("formato") === "plano") return NextResponse.json({ plan: storedPlan(a.s.org.id, a.p.id) }, { headers: { "Cache-Control": "no-store" } });
  const plan = sprayPlan(a.s.org.id, a.p.id);
  if (!plan.spots.length) return fail("Não há manchas para exportar.", 400);
  const now = new Date();
  return new NextResponse(new Uint8Array(zip(exportFiles(a.p.name, plan, now), now)), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="Aeromi_${safeName(a.p.name)}_${stamp(now)}.zip"`, "Cache-Control": "no-store" },
  });
}
