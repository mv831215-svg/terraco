# Plugin do Agisoft (menu "Terraço") — T1.6, ainda não feito

Falta transformar `reference/limpeza_curvas_metashape.py` num plugin sobre `terraco_pipeline`, com os itens
da especificação ("Plugin do Agisoft"): Aplicar perfil · Rodar pipeline a partir daqui · Limpar curvas de nível
(M1–M9) · Checar fotos do projeto · Enviar status ao painel.

Depende da **T1.3** (validar a API do Metashape numa máquina com licença: lista em
`packages/pipeline/terraco_pipeline/metashape_api.py`). O script de referência continua em `reference/` e nunca rodou
dentro do Metashape.
