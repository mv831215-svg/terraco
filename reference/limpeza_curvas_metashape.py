"""
limpeza_curvas_metashape.py — integra o curvas_limpas.py ao Agisoft Metashape Professional.

Instalação (uma vez por computador):
  1. No Prompt de Comando como administrador:
       "C:\\Program Files\\Agisoft\\Metashape Pro\\python\\python.exe" -m pip install scipy scikit-image tifffile pillow matplotlib
  2. Deixar este arquivo e o curvas_limpas.py na mesma pasta.
  3. Metashape: Ferramentas → Executar Script… → este arquivo. Cria o menu "Sistema UFRR → Limpar curvas de nível".
     Para carregar sempre: copiar os dois arquivos para %LOCALAPPDATA%\\Agisoft\\Metashape Pro\\scripts\\
No projeto aberto: (A) classifica solo, (B) gera o MDT só com solo sem apagar o MDS, (C) exporta MDT e MDS,
(D) roda M1–M9, (E) importa as curvas limpas e salva SHP, DXF, imagem e relatório.
As chamadas da API seguem a referência da versão 2.x e precisam ser validadas na primeira execução.
"""
import os, sys, json, traceback
import Metashape

PASTA_SCRIPT = os.path.dirname(os.path.abspath(__file__))
if PASTA_SCRIPT not in sys.path:
    sys.path.insert(0, PASTA_SCRIPT)

CONFIG = {
    "classificar_solo": True,
    "solo_max_angle": 10.0,          # graus
    "solo_max_distance": 0.5,        # metros (terreno plano; encosta: 1.0)
    "solo_cell_size": 50.0,          # metros (maior que o maior prédio)
    "mdt_resolucao_m": 0.10,
    "parametros_metodo": {},         # sobrescreve PADRAO do curvas_limpas.py
}

def _pasta_saida(doc):
    base = os.path.dirname(doc.path) if doc.path else os.path.expanduser("~")
    pasta = os.path.join(base, "curvas_limpas")
    os.makedirs(pasta, exist_ok=True)
    return pasta

def limpar_curvas(config=None):
    cfg = dict(CONFIG); cfg.update(config or {})
    doc = Metashape.app.document
    chunk = doc.chunk
    if chunk is None or chunk.point_cloud is None:
        Metashape.app.messageBox("Abra um projeto com nuvem de pontos gerada.")
        return
    try:
        import curvas_limpas as cl
    except ImportError as e:
        Metashape.app.messageBox("Faltam bibliotecas no Python do Metashape (scipy, scikit-image, tifffile, pillow).\n%s" % e)
        return

    pasta = _pasta_saida(doc)
    nome = os.path.splitext(os.path.basename(doc.path or "projeto"))[0]
    mdt_tif = os.path.join(pasta, nome + "_MDT_solo.tif")
    mds_tif = os.path.join(pasta, nome + "_MDS.tif")
    saida = os.path.join(pasta, nome + "_curvas_limpas")
    crs_wkt = chunk.crs.wkt if chunk.crs else None

    tem_mds = chunk.elevation is not None
    if tem_mds:
        chunk.exportRaster(path=mds_tif, source_data=Metashape.ElevationData,
                           resolution=max(cfg["mdt_resolucao_m"], 0.05))

    if cfg["classificar_solo"]:
        chunk.point_cloud.classifyGroundPoints(max_angle=cfg["solo_max_angle"],
                                               max_distance=cfg["solo_max_distance"],
                                               cell_size=cfg["solo_cell_size"])

    chunk.buildDem(source_data=Metashape.PointCloudData,
                   interpolation=Metashape.EnabledInterpolation,
                   classes=[Metashape.PointClass.Ground],
                   resolution=cfg["mdt_resolucao_m"])

    chunk.exportRaster(path=mdt_tif, source_data=Metashape.ElevationData,
                       resolution=cfg["mdt_resolucao_m"], save_world=True)

    P = dict(cl.PADRAO); P.update(cfg["parametros_metodo"])
    mdt, geo = cl.ler_geotiff(mdt_tif)
    mds, geo_mds = cl.ler_geotiff(mds_tif) if tem_mds and os.path.exists(mds_tif) else (None, None)
    log = {"parametros": P, "config": {k: v for k, v in cfg.items() if k != "parametros_metodo"}}
    zt, g, peso, log = cl.tratar_terreno(mdt, geo, mds, geo_mds, P, log)
    curvas, log = cl.gerar_curvas(zt, g, P, log)
    if not curvas:
        Metashape.app.messageBox("Nenhuma curva gerada. Confira o intervalo e o MDT.")
        return
    cl.escrever_shp(saida, curvas)
    if crs_wkt:
        with open(saida + ".prj", "w") as f:
            f.write(crs_wkt)
    cl.escrever_dxf(saida + ".dxf", curvas)
    try:
        cl.imagem_comparacao(saida + "_comparacao.png", zt, g, [], curvas, peso,
                             "Terreno tratado", "%d curvas limpas" % len(curvas))
    except Exception:
        pass  # matplotlib é opcional
    with open(saida + "_relatorio.json", "w", encoding="utf-8") as f:
        json.dump(log, f, indent=2, ensure_ascii=False)

    chunk.importShapes(path=saida + ".shp", replace=False)
    doc.save()
    Metashape.app.messageBox("Curvas limpas: %d (antes dos filtros: %d).\nArquivos em:\n%s"
                             % (log["curvas_finais"], log["curvas_geradas_antes_dos_filtros"], pasta))

def _executar():
    try:
        limpar_curvas()
    except Exception:
        Metashape.app.messageBox("Erro na limpeza de curvas:\n\n" + traceback.format_exc())

Metashape.app.addMenuItem("Sistema UFRR/Limpar curvas de nível", _executar)
print("Menu 'Sistema UFRR → Limpar curvas de nível' adicionado.")
