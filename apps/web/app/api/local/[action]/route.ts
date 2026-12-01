import { localAccount, localActivity, localMode } from "@/lib/server/local";
import { createPairingCode } from "@/lib/server/store";

export const dynamic = "force-dynamic";

// Usado só pelo programa instalado; o middleware exige a chave. Fora dele, não existe.
export async function GET(_: Request, { params }: { params: Promise<{ action: string }> }) {
  if (!localMode() || (await params).action !== "health") return new Response(null, { status: 404 });
  return Response.json({ ok: true, ...localActivity() });
}

export async function POST(_: Request, { params }: { params: Promise<{ action: string }> }) {
  if (!localMode() || (await params).action !== "pair-code") return new Response(null, { status: 404 });
  const { orgId, userId } = localAccount();
  return Response.json(createPairingCode(orgId, userId));
}
