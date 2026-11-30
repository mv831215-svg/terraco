import { NextRequest, NextResponse } from "next/server";

// "Nova entrega" na lista leva ao projeto com o modal "Conferir e entregar" já aberto.
export function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("projeto");
  const url = id && /^[0-9a-f-]{36}$/.test(id) ? `/projetos/${id}?entregar=1` : "/entregas";
  return NextResponse.redirect(new URL(url, req.url));
}
