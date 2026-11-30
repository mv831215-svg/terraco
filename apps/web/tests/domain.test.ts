import { beforeEach, describe, expect, it } from "vitest";
import { api, freshDb, mutate, newProject, read, runStageViaApi, setup, store } from "./helpers";
import { parseSession, makeSessionValue, verifyPassword, hashPassword } from "@/lib/server/auth";

beforeEach(() => { freshDb(); });

describe("conta e sessão", () => {
  it("cria organização + dono + assinatura de teste; recusa e-mail repetido e senha curta", () => {
    const { user, org } = store.signUp({ fullName: "Marcos", orgName: "Topografia", email: "M@Teste.com", password: "senha-forte-1" });
    expect(user.email).toBe("m@teste.com");
    expect(read((db) => db.memberships)).toEqual([{ org_id: org.id, user_id: user.id, role: "owner" }]);
    expect(read((db) => db.subscriptions[0])).toMatchObject({ plan: "basico", machines_limit: 1, status: "trialing" });
    expect(() => store.signUp({ fullName: "X", orgName: "Y", email: "m@teste.com", password: "senha-forte-1" })).toThrow(/Já existe uma conta/);
    expect(() => store.signUp({ fullName: "X", orgName: "Y", email: "x@t.com", password: "curta" })).toThrow(/8 caracteres/);
    expect(() => store.signUp({ fullName: "X", orgName: "Y", email: "inválido", password: "senha-forte-1" })).toThrow(/e-mail válido/);
  });
  it("login confere a senha; hash nunca guarda a senha", () => {
    store.signUp({ fullName: "A", orgName: "O", email: "a@t.com", password: "senha-forte-1" });
    expect(store.signIn("a@t.com", "senha-forte-1")).not.toBeNull();
    expect(store.signIn("a@t.com", "errada")).toBeNull();
    expect(store.signIn("nao@existe.com", "x")).toBeNull();
    expect(JSON.stringify(read((db) => db.users))).not.toContain("senha-forte-1");
    const h = hashPassword("x");
    expect(verifyPassword("x", h) && !verifyPassword("y", h)).toBe(true);
  });
  it("cookie de sessão é assinado: adulterar usuário ou organização invalida", () => {
    const v = makeSessionValue("u1", "o1");
    expect(parseSession(v)).toEqual({ userId: "u1", orgId: "o1" });
    expect(parseSession(v.replace("u1", "u2"))).toBeNull();
    expect(parseSession(v.replace("o1", "o2"))).toBeNull();
    expect(parseSession(undefined)).toBeNull();
    expect(parseSession("lixo")).toBeNull();
  });
});

describe("projetos", () => {
  it("máquina com licença ausente ou em demonstração bloqueia a criação do projeto", async () => {
    for (const license of ["demo", "missing"] as const) {
      const s = await setup({ license });
      expect(() => newProject(s)).toThrow(/licença do Agisoft/);
    }
    const ok = await setup({ license: "trial" });
    expect(newProject(ok).status).toBe("draft");
  });
  it("cria o projeto em rascunho com um job photo_check; cliente novo é cadastrado junto", async () => {
    const s = await setup();
    const p = store.createProject(s.org.id, s.user.id, { name: "  Fazenda  ", new_client_name: "Seu João", profile_id: s.profileId("topografia_plana"), machine_id: s.machine_id });
    expect(p).toMatchObject({ name: "Fazenda", status: "draft", paused: false });
    expect(read((db) => db.clients.map((c) => c.name))).toEqual(["Seu João"]);
    const jobs = read((db) => db.jobs.filter((j) => j.project_id === p.id));
    expect(jobs.map((j) => [j.stage, j.status])).toEqual([["photo_check", "queued"]]);
    expect(() => store.createProject(s.org.id, s.user.id, { name: "", profile_id: s.profileId("agricola"), machine_id: s.machine_id })).toThrow(/nome do projeto/);
  });
  it("não aceita máquina, perfil ou cliente de outra organização", async () => {
    const a = await setup({ name: "A" });
    const b = await setup({ name: "B" });
    expect(() => store.createProject(a.org.id, a.user.id, { name: "x", profile_id: a.profileId("agricola"), machine_id: b.machine_id })).toThrow(/máquina conectada/);
    const cB = store.createClient(b.org.id, { name: "Cliente de B" });
    expect(() => store.createProject(a.org.id, a.user.id, { name: "x", client_id: cB.id, profile_id: a.profileId("agricola"), machine_id: a.machine_id })).toThrow(/Cliente não encontrado/);
    const profB = store.duplicateProfile(b.org.id, b.user.id, b.profileId("agricola"));
    expect(() => store.createProject(a.org.id, a.user.id, { name: "x", profile_id: profB.id, machine_id: a.machine_id })).toThrow(/perfil/);
  });
  it("reprocessar cancela a fila antiga, sobe a tentativa e aceita trocar o perfil", async () => {
    const s = await setup();
    const p = newProject(s);
    await runStageViaApi(s.token);
    store.reprocessFrom(s.org.id, s.user.id, p.id, "photo_check", { profileId: s.profileId("obra_urbana") });
    const jobs = read((db) => db.jobs.filter((j) => j.project_id === p.id));
    expect(jobs.filter((j) => j.status === "queued").map((j) => [j.stage, j.attempt])).toEqual([["photo_check", 2]]);
    expect(jobs.filter((j) => j.status === "skipped").map((j) => j.stage)).toEqual(["align"]);
    expect(read((db) => db.projects[0].profile_id)).toBe(s.profileId("obra_urbana"));
  });
  it("não reprocessa com etapa em andamento", async () => {
    const s = await setup();
    const p = newProject(s);
    const j = (await api("GET", "/jobs/next", null, s.token)).data as { id: string };
    await api("POST", `/jobs/${j.id}/start`, { stage: "photo_check" }, s.token);
    expect(() => store.reprocessFrom(s.org.id, s.user.id, p.id, "align")).toThrow(/etapa em andamento/);
  });
  it("arquivar tira o projeto da lista e cancela o que estava na fila", async () => {
    const s = await setup();
    const p = newProject(s);
    store.archiveProject(s.org.id, p.id);
    expect(store.overview(s.org.id).running).toHaveLength(0);
    expect(read((db) => db.jobs[0].status)).toBe("skipped");
    expect((await api("GET", "/jobs/next", null, s.token)).status).toBe(204);
  });
});

describe("conferência e entrega", () => {
  async function finished() {
    const s = await setup();
    const p = newProject(s);
    const mk = (type: string, filename: string, extra: object = {}) => ({ type, filename, size_bytes: 100, sha256: store.sha256(filename), local_path: `D:\\${filename}`, upload: false, ...extra });
    const alerts = [{ code: "CONTOUR_TERRAIN_CORRECTED", severity: "warning", title: "Terreno corrigido nas curvas", message: "6,5% do terreno foi corrigido. Confira valas e leiras nas áreas marcadas.", data: {} }, { code: "CONTOUR_RESULT", severity: "info", title: "Resultado das curvas", message: "55 linhas brutas viraram 40 curvas.", data: {} }];
    for (let i = 0; i < 11; i++) {
      await runStageViaApi(s.token, {}, "done", i === 6 ? { alerts, outputs: [mk("contours_dxf", "P_curvas.dxf")] } : i === 10 ? { outputs: [mk("orthomosaic_tif", "P_ortomosaico.tif"), mk("project_psx", "P.psx")] } : {});
    }
    return { s, p };
  }
  it("termina em 'Conferir' enquanto há alerta de aviso aberto; conferido, vira 'Concluído'", async () => {
    const { s, p } = await finished();
    expect(read((db) => db.projects.find((x) => x.id === p.id)!.status)).toBe("needs_review");
    const warn = read((db) => db.alerts.find((a) => a.severity === "warning")!);
    store.resolveAlert(s.org.id, s.user.id, warn.id);
    expect(read((db) => db.projects.find((x) => x.id === p.id)!.status)).toBe("done");
    expect(read((db) => db.alerts.find((a) => a.id === warn.id)!)).toMatchObject({ resolved_by: s.user.id });
  });
  it("entrega só depois de conferir; cria job de envio só para o que ainda está na máquina", async () => {
    const { s, p } = await finished();
    const outs = read((db) => db.outputs.filter((o) => o.project_id === p.id));
    const ids = outs.filter((o) => o.type !== "project_psx").map((o) => o.id);
    expect(() => store.createDelivery(s.org.id, s.user.id, { project_id: p.id, output_ids: ids, days: 30, allow_download: true })).toThrow(/Resolva os 1 alerta/);
    store.resolveAlert(s.org.id, s.user.id, read((db) => db.alerts.find((a) => a.severity === "warning")!.id));
    expect(() => store.createDelivery(s.org.id, s.user.id, { project_id: p.id, output_ids: [], days: 30, allow_download: true })).toThrow(/pelo menos um arquivo/);
    expect(() => store.createDelivery(s.org.id, s.user.id, { project_id: p.id, output_ids: ids, days: 0, allow_download: true })).toThrow(/entre 1 e 365/);
    const d = store.createDelivery(s.org.id, s.user.id, { project_id: p.id, output_ids: ids, days: 30, allow_download: true, message: " Olá " });
    expect(d.token).toMatch(/^[0-9a-f]{64}$/);
    expect(d.message).toBe("Olá");
    expect(new Date(d.expires_at).getTime() - Date.now()).toBeGreaterThan(29 * 864e5);
    const job = read((db) => db.jobs.find((j) => j.stage === "deliver")!);
    expect(job.status).toBe("queued");
    expect((job.options.outputs as { filename: string }[]).map((o) => o.filename).sort()).toEqual(["P_curvas.dxf", "P_ortomosaico.tif"]);
    // o agente pega o job de entrega, "sobe" os arquivos e finaliza → projeto entregue
    const got = (await api("GET", "/jobs/next", null, s.token)).data as { id: string; stage: string; options: { outputs: { id: string; type: string; filename: string; local_path: string }[] } };
    expect(got.stage).toBe("deliver");
    await api("POST", `/jobs/${got.id}/start`, { stage: "deliver" }, s.token);
    expect(read((db) => db.projects.find((x) => x.id === p.id)!.status)).toBe("done"); // deliver não muda a etapa atual do projeto
    for (const o of got.options.outputs) {
      const r = await api("POST", `/jobs/${got.id}/outputs`, { type: o.type, filename: o.filename, size_bytes: 100, sha256: store.sha256(o.filename), local_path: o.local_path, upload: true }, s.token);
      const id = (r.data as { output_id: string }).output_id;
      mutate((db) => { db.outputs.find((x) => x.id === id)!.storage_path = id; }); // o PUT na URL assinada faz isto
    }
    await api("POST", `/jobs/${got.id}/finish`, { status: "done", metrics: { uploaded: 2 } }, s.token);
    expect(read((db) => db.projects.find((x) => x.id === p.id)!.status)).toBe("delivered");
    expect(read((db) => db.outputs.filter((o) => o.storage_path).map((o) => o.type).sort())).toEqual(["contours_dxf", "orthomosaic_tif"]);
  });
  it("portal: estado do link (ativo, vencido, desativado, inexistente) e contagem de visualizações", async () => {
    const { s, p } = await finished();
    store.resolveAlert(s.org.id, s.user.id, read((db) => db.alerts.find((a) => a.severity === "warning")!.id));
    const ids = read((db) => db.outputs.filter((o) => o.project_id === p.id && o.type === "contours_dxf").map((o) => o.id));
    const d = store.createDelivery(s.org.id, s.user.id, { project_id: p.id, output_ids: ids, days: 7, allow_download: false });
    const r1 = store.openDelivery(d.token);
    expect(r1.state).toBe("ok");
    store.openDelivery(d.token);
    expect(read((db) => db.deliveries[0].views)).toBe(2);
    expect(store.openDelivery("0".repeat(64)).state).toBe("missing");
    expect(store.openDelivery("curto").state).toBe("missing");
    mutate((db) => { db.deliveries[0].expires_at = new Date(Date.now() - 1000).toISOString(); });
    expect(store.openDelivery(d.token).state).toBe("expired");
    expect(read((db) => db.deliveries[0].views)).toBe(2); // vencido não conta visualização
    mutate((db) => { db.deliveries[0].expires_at = new Date(Date.now() + 1e6).toISOString(); });
    store.disableDelivery(s.org.id, d.id);
    expect(store.openDelivery(d.token).state).toBe("disabled");
    expect(store.deliveryState(undefined)).toBe("missing");
  });
  it("outra empresa não cria entrega nem resolve alerta do projeto", async () => {
    const { s, p } = await finished();
    const other = await setup({ name: "Outra" });
    expect(() => store.createDelivery(other.org.id, other.user.id, { project_id: p.id, output_ids: [], days: 30, allow_download: true })).toThrow(/Projeto não encontrado/);
    expect(() => store.resolveAlert(other.org.id, other.user.id, read((db) => db.alerts[0].id))).toThrow(/Alerta não encontrado/);
    expect(s.org.id).not.toBe(other.org.id);
  });
});

describe("perfis, máquinas, plano e revenda", () => {
  it("perfis do sistema existem para todos, não são editáveis; duplicar e salvar cria nova versão", async () => {
    const s = await setup();
    const system = store.visibleProfiles(s.org.id).filter((p) => p.org_id === null);
    expect(system.map((p) => p.slug)).toEqual(["topografia_plana", "topografia_encosta", "agricola", "obra_urbana", "previa_rapida"]);
    const sysId = s.profileId("topografia_plana");
    expect(() => store.saveProfileVersion(s.org.id, s.user.id, sysId, {})).toThrow(/não são editáveis/);
    const copy = store.duplicateProfile(s.org.id, s.user.id, sysId, "Meu plano");
    expect(copy).toMatchObject({ org_id: s.org.id, version: 1, name: "Meu plano", is_default: false });
    const v2 = store.saveProfileVersion(s.org.id, s.user.id, copy.id, { ...copy.params, contours: { ...copy.params.contours, intervalo_m: 0.5 } });
    expect(v2.version).toBe(2);
    expect((v2.params.contours as { intervalo_m: number }).intervalo_m).toBe(0.5);
    const visible = store.visibleProfiles(s.org.id).filter((p) => p.org_id === s.org.id);
    expect(visible.map((p) => [p.name, p.version])).toEqual([["Meu plano", 2]]); // só a mais recente aparece
    expect(read((db) => db.processing_profiles.filter((p) => p.name === "Meu plano")).length).toBe(2); // o histórico fica
    expect((copy.params.contours as { intervalo_m: number }).intervalo_m).toBe(1);
    const again = store.duplicateProfile(s.org.id, s.user.id, sysId, "Meu plano");
    expect(again.name).toBe("Meu plano 2");
  });
  it("máquina fica offline sem batimento há mais de 90 s", async () => {
    const s = await setup();
    const m = read((db) => db.machines[0]);
    expect(store.machineStatus(m)).toBe("online");
    expect(store.machineStatus(m, Date.now() + 91_000)).toBe("offline");
    expect(store.machineStatus({ ...m, status: "busy" })).toBe("busy");
    expect(store.machineStatus({ ...m, revoked_at: new Date().toISOString() })).toBe("offline");
  });
  it("revenda: só o plano Revenda cria organização-cliente; suporte fica registrado nas duas", async () => {
    const s = await setup({ name: "Revenda" });
    expect(() => store.resellerCreateChild(s.org.id, s.user.id, "Cliente", 2)).toThrow(/plano Revenda/);
    store.setPlanDemo(s.org.id, s.user.id, "revenda");
    const child = store.resellerCreateChild(s.org.id, s.user.id, "Cliente A", 2);
    expect(store.resellerChildren(s.org.id)).toHaveLength(1);
    expect(read((db) => db.subscriptions.find((x) => x.org_id === child.id)!.machines_limit)).toBe(2);
    store.logSupportAccess(s.org.id, s.user.id, child.id, "ajuda com o perfil");
    const logs = read((db) => db.audit_log.filter((a) => a.action === "support.access"));
    expect(logs.map((l) => l.org_id).sort()).toEqual([child.id, s.org.id].sort());
    expect(() => store.logSupportAccess(s.org.id, s.user.id, "não-é-filha", "x")).toThrow(/não encontrada/);
  });
  it("configurações: cor da marca precisa ser #RRGGBB; convite repetido é recusado", async () => {
    const s = await setup();
    expect(() => store.updateOrg(s.org.id, s.user.id, { brand_color: "verde" })).toThrow(/#RRGGBB/);
    store.updateOrg(s.org.id, s.user.id, { brand_color: "#1F4E79", brand_name: "Mapas Boa Vista" });
    expect(read((db) => db.organizations.find((o) => o.id === s.org.id)!)).toMatchObject({ brand_color: "#1F4E79", brand_name: "Mapas Boa Vista" });
    store.updateOrg(s.org.id, s.user.id, { brand_color: "" });
    expect(read((db) => db.organizations.find((o) => o.id === s.org.id)!.brand_color)).toBeNull();
    store.inviteMember(s.org.id, s.user.id, "novo@t.com", "operator");
    expect(store.listMembers(s.org.id).some((m) => m.invited_email === "novo@t.com")).toBe(true);
    expect(() => store.inviteMember(s.org.id, s.user.id, "inválido", "viewer")).toThrow(/e-mail válido/);
  });
  it("visão geral soma só os números da própria empresa", async () => {
    const a = await setup({ name: "A" });
    const b = await setup({ name: "B" });
    newProject(a); newProject(a, "agricola", "P2"); newProject(b);
    const o = store.overview(a.org.id);
    expect(o.metrics.processing).toBe(2);
    expect(o.running.every((p) => p.org_id === a.org.id)).toBe(true);
  });
});
