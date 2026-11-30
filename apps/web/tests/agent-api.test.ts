import { beforeEach, describe, expect, it } from "vitest";
import { api, freshDb, mutate, newProject, read, runStageViaApi, setup, store } from "./helpers";
import { PAIR_MAX_FAILS_PER_MIN, PROGRESS_MIN_INTERVAL_MS } from "@/lib/server/agent-api";
import { signedUrl, verifySignature, putFile, getFile } from "@/lib/server/storage";
import { STAGE_ORDER } from "@/lib/stages";

beforeEach(() => { freshDb(); });

describe("pareamento", () => {
  it("código de 6 dígitos serve uma vez; o banco guarda só o hash do token", async () => {
    const { user, org } = store.signUp({ fullName: "A", orgName: "Org", email: "a@t.com", password: "senha-forte-1" });
    const { code, expires_at } = store.createPairingCode(org.id, user.id);
    expect(code).toMatch(/^\d{6}$/);
    expect(new Date(expires_at).getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    const r = await api("POST", "/pair", { code, machine: { name: "PC", os: "Windows 11", cpu: "i7", ram_gb: 32, metashape_version: "2.3.2", agent_version: "0.1.0" } });
    expect(r.status).toBe(200);
    const { agent_token, machine_id, org: o } = r.data as { agent_token: string; machine_id: string; org: { name: string } };
    expect(agent_token).toMatch(/^[0-9a-f]{64}$/);
    expect(o.name).toBe("Org");
    const m = read((db) => db.machines.find((x) => x.id === machine_id)!);
    expect(m.agent_token_hash).toBe(store.sha256(agent_token));
    expect(JSON.stringify(read((db) => db))).not.toContain(agent_token);
    const again = await api("POST", "/pair", { code, machine: {} });
    expect(again.status).toBe(400);
  });
  it("código vencido ou inexistente é recusado com mensagem clara", async () => {
    const { user, org } = store.signUp({ fullName: "A", orgName: "Org", email: "a@t.com", password: "senha-forte-1" });
    const { code } = store.createPairingCode(org.id, user.id);
    mutate((db) => { db.pairing_codes[0].expires_at = new Date(Date.now() - 1000).toISOString(); });
    const r = await api("POST", "/pair", { code, machine: {} });
    expect(r.status).toBe(400);
    expect((r.data as { error: string }).error).toBe("Código inválido ou vencido. Gere um novo no painel.");
    expect((await api("POST", "/pair", { code: "12", machine: {} })).status).toBe(422);
  });
  it("trava tentativas em série (força bruta nos 6 dígitos)", async () => {
    const key = "atacante";
    for (let i = 0; i < PAIR_MAX_FAILS_PER_MIN; i++) expect((await api("POST", "/pair", { code: "000000", machine: {} }, undefined, {}, key)).status).toBe(400);
    expect((await api("POST", "/pair", { code: "000000", machine: {} }, undefined, {}, key)).status).toBe(429);
    expect((await api("POST", "/pair", { code: "000000", machine: {} }, undefined, {}, "outro-ip")).status).toBe(400);
  });
  it("respeita o limite de máquinas do plano", async () => {
    const s = await setup(); // plano básico: 1 máquina
    const { code } = store.createPairingCode(s.org.id, s.user.id);
    const r = await api("POST", "/pair", { code, machine: { name: "PC-2" } });
    expect(r.status).toBe(402);
    expect((r.data as { error: string }).error).toMatch(/permite 1 máquina/);
  });
});

describe("autenticação do agente", () => {
  it("sem token, token errado e token revogado: 401", async () => {
    const s = await setup();
    expect((await api("GET", "/jobs/next", null)).status).toBe(401);
    expect((await api("GET", "/jobs/next", null, "x".repeat(64))).status).toBe(401);
    expect((await api("GET", "/jobs/next", null, s.token)).status).toBe(204);
    store.revokeMachine(s.org.id, s.user.id, s.machine_id);
    expect((await api("GET", "/jobs/next", null, s.token)).status).toBe(401);
  });
  it("heartbeat atualiza licença, disco e estado; devolve a hora do servidor e jobs pendentes", async () => {
    const s = await setup({ license: "trial" });
    newProject(s);
    const r = await api("POST", "/heartbeat", { status: "busy", license_status: "demo", current_job_id: null, free_disk_gb: 31 }, s.token);
    expect(r.data).toMatchObject({ pending_jobs: 1 });
    expect(typeof (r.data as { server_time: string }).server_time).toBe("string");
    const m = read((db) => db.machines[0]);
    expect(m).toMatchObject({ status: "busy", license_status: "demo", free_disk_gb: 31 });
    expect((await api("POST", "/heartbeat", { status: "ligado", license_status: "active" }, s.token)).status).toBe(422);
  });
  it("uma máquina não mexe nos jobs de outra empresa", async () => {
    const a = await setup({ name: "A" });
    const b = await setup({ name: "B" });
    newProject(a);
    const job = (await api("GET", "/jobs/next", null, a.token)).data as { id: string };
    const r = await api("POST", `/jobs/${job.id}/finish`, { status: "done", metrics: {} }, b.token);
    expect(r.status).toBe(403);
    expect((await api("GET", "/jobs/next", null, b.token)).status).toBe(204);
  });
});

describe("fila e etapas", () => {
  it("o projeto percorre as 11 etapas e termina concluído, com métricas no projeto", async () => {
    const s = await setup();
    const p = newProject(s);
    const seen: string[] = [];
    for (let i = 0; i < 11; i++) {
      const { job, fin } = await runStageViaApi(s.token, i === 0 ? { n_photos: 102, gsd_cm: 1.82, suggested_epsg: 31974, area_ha_est: 48.26 } : {});
      seen.push(job.stage);
      expect((fin.data as { next_stage: string | null }).next_stage).toBe(i < 10 ? STAGE_ORDER[i + 1] : null);
    }
    expect(seen).toEqual(STAGE_ORDER);
    const proj = read((db) => db.projects.find((x) => x.id === p.id)!);
    expect(proj).toMatchObject({ status: "done", photos_count: 102, gsd_cm: 1.82, crs_epsg: 31974, area_ha: 48.3 });
    expect((await api("GET", "/jobs/next", null, s.token)).status).toBe(204);
  });
  it("etapas que o perfil pula não entram na fila (agrícola)", async () => {
    const s = await setup();
    newProject(s, "agricola");
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) seen.push((await runStageViaApi(s.token)).job.stage);
    expect(seen).toEqual(["photo_check", "align", "optimize", "point_cloud", "dsm", "orthomosaic", "vegetation_index", "export"]);
    expect((await api("GET", "/jobs/next", null, s.token)).status).toBe(204);
  });
  it("job traz o perfil resolvido (parâmetros por etapa e etapas puladas) para o agente", async () => {
    const s = await setup();
    newProject(s, "agricola");
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { profile_id: string; profile: { params: Record<string, Record<string, unknown>>; pular: string[] } };
    expect(j.profile_id).toBe("agricola");
    expect(j.profile.pular).toEqual(["classify_ground", "dtm", "contours"]);
    expect(j.profile.params.point_cloud).toMatchObject({ qualidade: "media", filtragem: "moderada", calcular_confianca: true });
  });
  it("falha marca o projeto como falhou e não cria a etapa seguinte", async () => {
    const s = await setup();
    const p = newProject(s);
    await runStageViaApi(s.token);
    const { fin } = await runStageViaApi(s.token, {}, "failed", { error_message: "Nenhuma foto alinhou." });
    expect((fin.data as { next_stage: null }).next_stage).toBeNull();
    expect(read((db) => db.projects.find((x) => x.id === p.id)!.status)).toBe("failed");
    expect((await api("GET", "/jobs/next", null, s.token)).status).toBe(204);
    store.reprocessFrom(s.org.id, s.user.id, p.id, "align");
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { stage: string; attempt: number; options: { reprocess: boolean } };
    expect(j).toMatchObject({ stage: "align", attempt: 2, options: { reprocess: true } });
  });
  it("projeto pausado não entrega job; ao retomar volta a entregar", async () => {
    const s = await setup();
    const p = newProject(s);
    store.setPaused(s.org.id, p.id, true);
    expect((await api("GET", "/jobs/next", null, s.token)).status).toBe(204);
    store.setPaused(s.org.id, p.id, false);
    expect((await api("GET", "/jobs/next", null, s.token)).status).toBe(200);
  });
  it("só um job por projeto em execução; a ordem da fila respeita a posição e pode ser reordenada", async () => {
    const s = await setup();
    const p1 = newProject(s, "topografia_plana", "P1");
    const p2 = newProject(s, "topografia_plana", "P2");
    const p3 = newProject(s, "topografia_plana", "P3");
    // P1 começa; o agente pede o próximo e recebe P2 (P1 já está em execução)
    const first = (await api("GET", "/jobs/next", null, s.token)).data as { id: string; project_id: string };
    expect(first.project_id).toBe(p1.id);
    await api("POST", `/jobs/${first.id}/start`, { stage: "photo_check" }, s.token);
    expect(((await api("GET", "/jobs/next", null, s.token)).data as { project_id: string }).project_id).toBe(p2.id);
    // o operador sobe P3 na frente de P2
    const q3 = read((db) => db.jobs.find((j) => j.project_id === p3.id)!);
    store.moveJob(s.org.id, q3.id, -1);
    expect(((await api("GET", "/jobs/next", null, s.token)).data as { project_id: string }).project_id).toBe(p3.id);
    // subir o primeiro da fila não faz nada (já é o primeiro)
    const order = () => read((db) => db.jobs.filter((j) => j.status === "queued").sort((a, b) => a.position - b.position).map((j) => j.project_id));
    expect(order()).toEqual([p3.id, p2.id]);
    store.moveJob(s.org.id, q3.id, -1);
    expect(order()).toEqual([p3.id, p2.id]);
    store.moveJob(s.org.id, q3.id, 1);
    expect(order()).toEqual([p2.id, p3.id]);
  });
  it("progresso: limite de taxa e pedido de cancelamento", async () => {
    const s = await setup();
    const p = newProject(s);
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { id: string };
    await api("POST", `/jobs/${j.id}/start`, { stage: "photo_check" }, s.token);
    expect((await api("POST", `/jobs/${j.id}/progress`, { stage: "photo_check", percent: 10, eta_seconds: 30, message: "Lendo as fotos" }, s.token)).status).toBe(200);
    const fast = await api("POST", `/jobs/${j.id}/progress`, { stage: "photo_check", percent: 20 }, s.token);
    expect(fast.status).toBe(429);
    await new Promise((r) => setTimeout(r, PROGRESS_MIN_INTERVAL_MS + 50));
    store.cancelJob(s.org.id, j.id);
    const ok = await api("POST", `/jobs/${j.id}/progress`, { stage: "photo_check", percent: 30 }, s.token);
    expect(ok).toEqual({ status: 200, data: { cancel: true } });
    expect(read((db) => db.jobs.find((x) => x.id === j.id)!)).toMatchObject({ progress: 30, status: "running" });
    expect(read((db) => db.logs.some((l) => l.project_id === p.id && l.text.includes("Lendo as fotos")))).toBe(true);
    expect((await api("POST", `/jobs/${j.id}/progress`, { stage: "photo_check", percent: 150 }, s.token)).status).toBe(422);
  });
  it("Idempotency-Key: o mesmo evento reenviado não é aplicado duas vezes", async () => {
    const s = await setup();
    newProject(s);
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { id: string };
    const hdr = { "idempotency-key": "evento-42" };
    const body = [{ code: "NO_GCP", severity: "info", title: "Sem pontos de controle", message: "Sem pontos de controle: precisão absoluta de 1 a 3 m.", data: {} }];
    for (let i = 0; i < 3; i++) expect((await api("POST", `/jobs/${j.id}/alerts`, body, s.token, hdr)).status).toBe(200);
    expect(read((db) => db.alerts.length)).toBe(1);
  });
  it("validação: corpo inválido vira 422 com a lista do que está errado", async () => {
    const s = await setup();
    newProject(s);
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { id: string };
    const r = await api("POST", `/jobs/${j.id}/outputs`, { type: "x", filename: "a", sha256: "curto" }, s.token);
    expect(r.status).toBe(422);
    expect((r.data as { error: string }).error).toMatch(/sha256/);
    expect((await api("POST", `/jobs/${j.id}/start`, { stage: "etapa_inventada" }, s.token)).status).toBe(422);
    expect((await api("POST", "/jobs/não-é-uuid/start", { stage: "align" }, s.token)).status).toBe(404);
  });
});

describe("arquivos: só o leve sobe sozinho; URL assinada de curta duração", () => {
  it("outputs devolve URL de envio assinada; PUT grava e marca o arquivo na nuvem; GET exige assinatura", async () => {
    const s = await setup();
    const p = newProject(s);
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { id: string };
    const out = await api("POST", `/jobs/${j.id}/outputs`, { type: "preview_png", filename: "P_previa.webp", size_bytes: 5, sha256: "a".repeat(64), local_path: "D:\\x\\P_previa.webp", upload: true }, s.token);
    const { output_id, upload_url } = out.data as { output_id: string; upload_url: string };
    expect(upload_url).toMatch(/^http:\/\/panel\.test\/api\/storage\/[0-9a-f-]{36}\?e=\d+&s=[0-9a-f]{64}$/);
    const id = upload_url.split("/api/storage/")[1].split("?")[0];
    expect(id).toBe(output_id);
    const q = new URL(upload_url).searchParams;
    expect(verifySignature("PUT", id, q.get("e"), q.get("s"))).toBe(true);
    expect(verifySignature("GET", id, q.get("e"), q.get("s"))).toBe(false); // assinatura de PUT não serve para GET
    putFile(id, Buffer.from("conteudo"));
    expect(getFile(id)!.toString()).toBe("conteudo");
    const get = new URL("http://x" + signedUrl(id, "GET", 60)).searchParams;
    expect(verifySignature("GET", id, get.get("e"), get.get("s"))).toBe(true);
    expect(verifySignature("GET", id, String(Math.floor(Date.now() / 1000) - 5), get.get("s"))).toBe(false); // vencida
    expect(verifySignature("GET", id, get.get("e"), "0".repeat(64))).toBe(false); // adulterada
    expect(verifySignature("GET", id, null, null)).toBe(false);
    expect(getFile("../../etc/passwd")).toBeNull(); // sem path traversal
    expect(p.id).toBeTruthy();
  });
  it("sem upload=true o arquivo grande fica só registrado (na máquina)", async () => {
    const s = await setup();
    newProject(s);
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { id: string };
    const out = await api("POST", `/jobs/${j.id}/outputs`, { type: "orthomosaic_tif", filename: "P_ortomosaico.tif", size_bytes: 1_820_000_000, sha256: "b".repeat(64), local_path: "D:\\x\\o.tif", upload: false }, s.token);
    expect((out.data as { upload_url?: string }).upload_url).toBeUndefined();
    expect(read((db) => db.outputs[0].storage_path)).toBeNull();
  });
  it("reenviar o mesmo arquivo atualiza o registro em vez de duplicar", async () => {
    const s = await setup();
    newProject(s);
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { id: string };
    const body = { type: "dtm_tif", filename: "P_MDT.tif", size_bytes: 10, sha256: "c".repeat(64), local_path: "D:\\a.tif", upload: false };
    const a = await api("POST", `/jobs/${j.id}/outputs`, body, s.token);
    const b = await api("POST", `/jobs/${j.id}/outputs`, { ...body, upload: true }, s.token);
    expect((a.data as { output_id: string }).output_id).toBe((b.data as { output_id: string }).output_id);
    expect(read((db) => db.outputs.length)).toBe(1);
  });
});
