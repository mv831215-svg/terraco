import { NextRequest, NextResponse } from "next/server";
import { handleAgent } from "@/lib/server/agent-api";

export const dynamic = "force-dynamic";

async function go(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  let body: unknown = null;
  if (req.method !== "GET") {
    try { body = await req.json(); } catch { return NextResponse.json({ error: "JSON inválido." }, { status: 400 }); }
  }
  const res = await handleAgent({
    method: req.method, route: "/" + path.join("/"), headers: Object.fromEntries(req.headers), body,
    origin: req.nextUrl.origin, clientKey: req.headers.get("x-forwarded-for") ?? "local",
  });
  return res.data === null ? new NextResponse(null, { status: res.status }) : NextResponse.json(res.data, { status: res.status });
}
export { go as GET, go as POST };
