"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { canAdmin, canWrite, clearSession, requireSession, setSession } from "@/lib/server/auth";
import * as store from "@/lib/server/store";
import { seedDemo } from "@/lib/server/demo";
import { deriveBrand } from "@/lib/brand";
import type { Org, Role, Stage } from "@/lib/types";
import type { FormState } from "@/components/action-form";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const fail = (e: unknown): FormState => {
  if (e instanceof store.DomainError) return { error: e.message };
  console.error(e);
  return { error: "Algo deu errado. Tente de novo; se persistir, fale com o suporte." };
};
const guardWrite = async () => { const s = await requireSession(); if (!canWrite(s.role)) throw new store.DomainError("Seu papel é só de leitura. Peça a um administrador para alterar.", 403); return s; };
const guardAdmin = async () => { const s = await requireSession(); if (!canAdmin(s.role)) throw new store.DomainError("Só donos e administradores fazem isto.", 403); return s; };

// --- conta ------------------------------------------------------------------------------------
export async function signInAction(_: FormState, fd: FormData): Promise<FormState> {
  const r = store.signIn(str(fd, "email"), String(fd.get("password") ?? ""));
  if (!r) return { error: "E-mail ou senha não conferem." };
  await setSession(r.user.id, r.org.id);
  redirect("/");
}
export async function signUpAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const r = store.signUp({ fullName: str(fd, "name"), orgName: str(fd, "org"), email: str(fd, "email"), password: String(fd.get("password") ?? "") });
    await setSession(r.user.id, r.org.id);
  } catch (e) { return fail(e); }
  redirect("/");
}
export async function demoLoginAction(): Promise<void> {
  const r = seedDemo();
  await setSession(r.user.id, r.org.id);
  redirect("/");
}
export async function signOutAction(): Promise<void> {
  await clearSession();
  redirect("/entrar");
}

// --- projetos -----------------------------------------------------------------------------------
export async function createProjectAction(_: FormState, fd: FormData): Promise<FormState> {
  let id = "";
  try {
    const s = await guardWrite();
    const p = store.createProject(s.org.id, s.user.id, {
      name: str(fd, "name"), client_id: str(fd, "client_id") || null, new_client_name: str(fd, "new_client_name"), location_name: str(fd, "location_name"),
      profile_id: str(fd, "profile_id"), machine_id: str(fd, "machine_id"),
    });
    id = p.id;
  } catch (e) { return fail(e); }
  revalidatePath("/", "layout");
  redirect(`/projetos/${id}`);
}
export async function reprocessAction(projectId: string, stage: Stage, formData: FormData): Promise<void> {
  const s = await guardWrite();
  const profileId = String(formData.get("profile_id") ?? "") || undefined;
  store.reprocessFrom(s.org.id, s.user.id, projectId, stage, { profileId });
  revalidatePath(`/projetos/${projectId}`);
}
export async function requestMapAction(projectId: string): Promise<void> {
  const s = await guardWrite();
  store.requestMap(s.org.id, s.user.id, projectId);
  revalidatePath(`/projetos/${projectId}`);
}
export async function cancelJobAction(projectId: string, jobId: string): Promise<void> {
  const s = await guardWrite();
  store.cancelJob(s.org.id, jobId);
  revalidatePath(`/projetos/${projectId}`);
  revalidatePath("/fila");
}
export async function pauseAction(projectId: string, paused: boolean): Promise<void> {
  const s = await guardWrite();
  store.setPaused(s.org.id, projectId, paused);
  revalidatePath(`/projetos/${projectId}`);
}
export async function archiveProjectAction(projectId: string): Promise<void> {
  const s = await guardWrite();
  store.archiveProject(s.org.id, projectId);
  revalidatePath("/projetos");
}
export async function duplicateProjectAction(projectId: string): Promise<void> {
  const s = await guardWrite();
  const p = store.duplicateProject(s.org.id, s.user.id, projectId);
  redirect(`/projetos/${p.id}`);
}
export async function resolveAlertAction(projectId: string, alertId: string): Promise<void> {
  const s = await guardWrite();
  store.resolveAlert(s.org.id, s.user.id, alertId);
  revalidatePath(`/projetos/${projectId}`);
}
export async function uploadOutputAction(projectId: string, outputId: string): Promise<void> {
  const s = await guardWrite();
  store.requestUpload(s.org.id, projectId, outputId);
  revalidatePath(`/projetos/${projectId}`);
}
export async function moveJobAction(jobId: string, dir: -1 | 1): Promise<void> {
  const s = await guardWrite();
  store.moveJob(s.org.id, jobId, dir);
  revalidatePath("/fila");
}

// --- máquinas ---------------------------------------------------------------------------------------
export async function createPairingCodeAction(_: FormState): Promise<FormState & { code?: string; expires?: string }> {
  try {
    const s = await guardAdmin();
    const c = store.createPairingCode(s.org.id, s.user.id);
    return { ok: "Código gerado.", code: c.code, expires: c.expires_at };
  } catch (e) { return fail(e); }
}
export async function renameMachineAction(id: string, _: FormState, fd: FormData): Promise<FormState> {
  try { const s = await guardAdmin(); store.renameMachine(s.org.id, id, str(fd, "name")); revalidatePath("/maquinas"); return { ok: "Nome salvo." }; } catch (e) { return fail(e); }
}
export async function revokeMachineAction(id: string): Promise<void> {
  const s = await guardAdmin();
  store.revokeMachine(s.org.id, s.user.id, id);
  revalidatePath("/maquinas");
}

// --- clientes ------------------------------------------------------------------------------------------
export async function createClientAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const s = await guardWrite();
    store.createClient(s.org.id, { name: str(fd, "name"), document: str(fd, "document"), email: str(fd, "email"), phone: str(fd, "phone"), notes: str(fd, "notes") });
    revalidatePath("/clientes");
    return { ok: "Cliente salvo." };
  } catch (e) { return fail(e); }
}

// --- perfis ----------------------------------------------------------------------------------------------
export async function duplicateProfileAction(profileId: string): Promise<void> {
  const s = await guardAdmin();
  const p = store.duplicateProfile(s.org.id, s.user.id, profileId);
  redirect(`/perfis/${p.id}`);
}
export async function saveProfileAction(profileId: string, _: FormState, fd: FormData): Promise<FormState> {
  let newId = "";
  try {
    const s = await guardAdmin();
    const base = store.visibleProfiles(s.org.id).find((p) => p.id === profileId);
    if (!base) throw new store.DomainError("Perfil não encontrado.", 404);
    const params = structuredClone(base.params);
    for (const [k, v] of fd.entries()) {
      const m = /^p:([a-z_]+):([a-z_0-9]+)$/.exec(k);
      if (!m) continue;
      const cur = params[m[1]]?.[m[2]];
      if (cur === undefined) continue;
      params[m[1]][m[2]] = typeof cur === "number" ? Number(String(v).replace(",", ".")) : typeof cur === "boolean" ? v === "true" : v;
      if (typeof cur === "number" && !Number.isFinite(params[m[1]][m[2]] as number)) throw new store.DomainError(`O valor de “${m[2]}” precisa ser um número.`);
    }
    newId = store.saveProfileVersion(s.org.id, s.user.id, profileId, params).id;
  } catch (e) { return fail(e); }
  revalidatePath("/perfis");
  redirect(`/perfis/${newId}`);
}

// --- entregas ----------------------------------------------------------------------------------------------
export async function createDeliveryAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const s = await guardWrite();
    store.createDelivery(s.org.id, s.user.id, {
      project_id: str(fd, "project_id"), output_ids: fd.getAll("output_ids").map(String), days: Number(fd.get("days") ?? 30),
      allow_download: fd.get("allow_download") === "on", message: str(fd, "message"),
    });
    revalidatePath("/entregas");
    revalidatePath(`/projetos/${str(fd, "project_id")}`);
    return { ok: "Entrega criada. Copie o link na lista." };
  } catch (e) { return fail(e); }
}
export async function disableDeliveryAction(id: string): Promise<void> {
  const s = await guardWrite();
  store.disableDelivery(s.org.id, id);
  revalidatePath("/entregas");
}

// --- configurações -----------------------------------------------------------------------------------------------
export async function updateOrgAction(_: FormState, fd: FormData): Promise<FormState> {
  try { const s = await guardAdmin(); store.updateOrg(s.org.id, s.user.id, { name: str(fd, "name") }); revalidatePath("/", "layout"); return { ok: "Dados da empresa salvos." }; } catch (e) { return fail(e); }
}
export async function saveBrandAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const s = await guardAdmin();
    const color = str(fd, "brand_color");
    const patch: Parameters<typeof store.updateOrg>[2] = { brand_name: str(fd, "brand_name"), brand_color: color };
    const logo = fd.get("logo");
    if (logo instanceof File && logo.size > 0) {
      if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(logo.type)) throw new store.DomainError("O logotipo precisa ser PNG, JPG, SVG ou WebP.");
      if (logo.size > 200_000) throw new store.DomainError("O logotipo pode ter até 200 KB.");
      patch.brand_logo_url = `data:${logo.type};base64,${Buffer.from(await logo.arrayBuffer()).toString("base64")}`;
    }
    store.updateOrg(s.org.id, s.user.id, patch);
    revalidatePath("/", "layout");
    const b = deriveBrand(color);
    return { ok: color && !b.ok ? (b.reason ?? "Marca salva.") : "Marca salva." };
  } catch (e) { return fail(e); }
}
export async function inviteAction(_: FormState, fd: FormData): Promise<FormState> {
  try { const s = await guardAdmin(); store.inviteMember(s.org.id, s.user.id, str(fd, "email"), str(fd, "role") as Role); revalidatePath("/configuracoes"); return { ok: "Convite registrado." }; } catch (e) { return fail(e); }
}

// --- plano e revenda ----------------------------------------------------------------------------------------------
export async function setPlanAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const s = await guardAdmin();
    if (process.env.TERRACO_DEMO === "0") throw new store.DomainError("A troca de plano é feita pela cobrança.", 403);
    store.setPlanDemo(s.org.id, s.user.id, str(fd, "plan") as Org["plan"]);
    revalidatePath("/", "layout");
    return { ok: "Plano alterado (demonstração)." };
  } catch (e) { return fail(e); }
}
export async function createChildOrgAction(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const s = await guardAdmin();
    store.resellerCreateChild(s.org.id, s.user.id, str(fd, "name"), Number(fd.get("limit") ?? 1));
    revalidatePath("/revenda");
    return { ok: "Organização criada." };
  } catch (e) { return fail(e); }
}
export async function supportAccessAction(childId: string, fd: FormData): Promise<void> {
  const s = await guardAdmin();
  const reason = String(fd.get("reason") ?? "").trim();
  if (!reason) throw new store.DomainError("Informe o motivo do acesso de suporte.");
  store.logSupportAccess(s.org.id, s.user.id, childId, reason);
  await setSession(s.user.id, childId);
  redirect("/");
}
