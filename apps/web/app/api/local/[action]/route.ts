import { read } from "@/lib/server/db";
import { localAccount, localActivity, localMode } from "@/lib/server/local";
import { sprayPlan } from "@/lib/server/spray";
import { createPairingCode } from "@/lib/server/store";
import { DELIVERABLE_OUTPUTS } from "@/lib/stages";
import { exportFiles, safeName } from "@/lib/spray";

export const dynamic = "force-dynamic";
const none = () => new Response(null, { status: 404 });

// Usado só pelo programa instalado; o middleware exige a chave. Fora dele, não existe.
export async function GET(req: Request, { params }: { params: Promise<{ action: string }> }) {
  if (!localMode()) return none();
  const { action } = await params;
  if (action === "health") return Response.json({ ok: true, ...localActivity() });
  const { orgId } = localAccount();
  const id = new URL(req.url).searchParams.get("project");
  const project = read((db) => db.projects.find((p) => p.id === id && p.org_id === orgId));
  if (!project) return none();
  // os caminhos dos arquivos saem sempre daqui, nunca da página
  if (action === "project-files") {
    const outputs = read((db) => db.outputs.filter((o) => o.org_id === orgId && o.project_id === project.id && o.local_path && (o.type === "map_tiles" || DELIVERABLE_OUTPUTS.has(o.type))));
    return Response.json({ name: safeName(project.name), files: outputs.map((o) => ({ id: o.id, type: o.type, filename: o.filename, path: o.local_path })) });
  }
  if (action === "spray-export") {
    const plan = sprayPlan(orgId, project.id);
    if (!plan.spots.length) return Response.json({ error: "Não há manchas para exportar." }, { status: 400 });
    return Response.json({ files: exportFiles(project.name, plan).map((f) => ({ path: f.path, data: Buffer.from(f.data).toString("base64") })) });
  }
  return none();
}

export async function POST(_: Request, { params }: { params: Promise<{ action: string }> }) {
  if (!localMode() || (await params).action !== "pair-code") return none();
  const { orgId, userId } = localAccount();
  return Response.json(createPairingCode(orgId, userId));
}
