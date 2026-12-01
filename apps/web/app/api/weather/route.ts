import { NextRequest, NextResponse } from "next/server";
import { canWrite, getSession } from "@/lib/server/auth";
import { projectCenter } from "@/lib/server/dashboard";
import { DomainError } from "@/lib/server/store";
import { setContact, weather, weatherEnabled } from "@/lib/server/weather";

export const dynamic = "force-dynamic";
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Situação e previsão para o levantamento mais recente. Nada é consultado fora enquanto estiver desligada. */
export async function GET() {
  const s = await getSession();
  if (!s) return fail("Entre de novo.", 401);
  const place = projectCenter(s.org.id);
  const enabled = weatherEnabled(s.org.id);
  const result = enabled && place ? await weather(s.org.id, place.lat, place.lon) : null;
  return NextResponse.json({ enabled, place: place?.name ?? null, ...result }, { headers: { "Cache-Control": "no-store" } });
}

/** Liga (com contato) ou desliga (contact: null). */
export async function PUT(req: NextRequest) {
  // só JSON: um formulário de outro site não consegue mandar este tipo sem a permissão do navegador
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail("Envie JSON.", 415);
  const s = await getSession();
  if (!s) return fail("Entre de novo.", 401);
  if (!canWrite(s.role)) return fail("Seu acesso é só de leitura.", 403);
  let body: { contact?: unknown };
  try { body = await req.json(); } catch { return fail("JSON inválido.", 400); }
  if (body.contact !== null && typeof body.contact !== "string") return fail("Informe o contato.", 400);
  try {
    setContact(s.org.id, body.contact);
  } catch (e) {
    if (e instanceof DomainError) return fail(e.message, e.status);
    throw e;
  }
  return NextResponse.json({ ok: true });
}
