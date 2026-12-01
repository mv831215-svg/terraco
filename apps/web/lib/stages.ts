import type { JobStatus, ProjectStatus, Severity, Stage } from "./types";

// As 11 etapas da especificação, na ordem (a "Linha de etapas" da tela W5). `deliver` é a entrega ao cliente.
export const STAGE_ORDER: Stage[] = [
  "photo_check", "align", "optimize", "point_cloud", "classify_ground", "dtm",
  "dsm", "contours", "orthomosaic", "vegetation_index", "export",
];

export const STAGE_LABEL: Record<Stage, string> = {
  photo_check: "Checagem das fotos",
  align: "Alinhamento",
  optimize: "Otimização das câmeras",
  point_cloud: "Nuvem de pontos",
  classify_ground: "Classificação de solo",
  dtm: "MDT",
  contours: "Curvas de nível",
  dsm: "MDS",
  orthomosaic: "Ortomosaico",
  vegetation_index: "Índice de vegetação",
  export: "Exportação",
  deliver: "Entrega ao cliente",
};

export const STAGE_SHORT: Record<Stage, string> = {
  photo_check: "Fotos", align: "Alinhar", optimize: "Otimizar", point_cloud: "Nuvem", classify_ground: "Solo", dtm: "MDT",
  contours: "Curvas", dsm: "MDS", orthomosaic: "Ortomosaico", vegetation_index: "Índice", export: "Exportar", deliver: "Entregar",
};

export type PillTone = "success" | "warning" | "danger" | "info" | "running" | "neutral";
export type IconName = "circle-check" | "triangle-alert" | "circle-x" | "loader-circle" | "info" | "send" | "clock" | "file";

export const PROJECT_STATUS: Record<ProjectStatus, { label: string; tone: PillTone; icon: IconName }> = {
  draft: { label: "Rascunho", tone: "neutral", icon: "file" },
  queued: { label: "Na fila", tone: "info", icon: "clock" },
  running: { label: "Processando", tone: "running", icon: "loader-circle" },
  needs_review: { label: "Conferir", tone: "warning", icon: "triangle-alert" },
  done: { label: "Concluído", tone: "success", icon: "circle-check" },
  failed: { label: "Falhou", tone: "danger", icon: "circle-x" },
  delivered: { label: "Entregue", tone: "success", icon: "send" },
};

export const JOB_STATUS: Record<JobStatus, { label: string; tone: PillTone; icon: IconName }> = {
  queued: { label: "Na fila", tone: "info", icon: "clock" },
  running: { label: "Processando", tone: "running", icon: "loader-circle" },
  done: { label: "Concluído", tone: "success", icon: "circle-check" },
  failed: { label: "Falhou", tone: "danger", icon: "circle-x" },
  skipped: { label: "Pulada", tone: "neutral", icon: "info" },
};

export const SEVERITY: Record<Severity, { label: string; tone: PillTone; icon: IconName }> = {
  info: { label: "Informação", tone: "info", icon: "info" },
  warning: { label: "Conferir", tone: "warning", icon: "triangle-alert" },
  danger: { label: "Erro", tone: "danger", icon: "circle-x" },
};

export const LICENSE: Record<string, { label: string; tone: PillTone; icon: IconName }> = {
  active: { label: "Licença ativa", tone: "success", icon: "circle-check" },
  trial: { label: "Avaliação", tone: "warning", icon: "triangle-alert" },
  demo: { label: "Modo demonstração", tone: "danger", icon: "circle-x" },
  missing: { label: "Sem licença", tone: "danger", icon: "circle-x" },
};

export const MACHINE_STATUS: Record<string, { label: string; tone: PillTone; icon: IconName }> = {
  online: { label: "Online", tone: "success", icon: "circle-check" },
  busy: { label: "Processando", tone: "running", icon: "loader-circle" },
  offline: { label: "Offline", tone: "neutral", icon: "circle-x" },
};

export const OUTPUT_LABEL: Record<string, string> = {
  orthomosaic_tif: "Ortomosaico (GeoTIFF)", dtm_tif: "MDT (GeoTIFF)", dsm_tif: "MDS (GeoTIFF)", vari_color_tif: "VARI em cores",
  vari_values_tif: "VARI em valores", contours_shp: "Curvas (SHP)", contours_dxf: "Curvas (DXF)", contours_geojson: "Curvas (GeoJSON)",
  report_pdf: "Relatório (PDF)", preview_png: "Prévia", preview_tiles: "Blocos de prévia", map_tiles: "Mapa em alta resolução", comparison_png: "Comparação antes/depois", project_psx: "Projeto do Agisoft",
};

// Arquivos leves sobem sozinhos; o resto só na entrega ao cliente (regra 6).
export const LIGHT_OUTPUTS = new Set(["preview_png", "preview_tiles", "contours_geojson", "comparison_png", "report_pdf"]);
// O que o cliente final pode receber (o .psx do Agisoft nunca).
export const DELIVERABLE_OUTPUTS = new Set([
  "orthomosaic_tif", "dtm_tif", "dsm_tif", "vari_color_tif", "vari_values_tif", "contours_shp", "contours_dxf", "contours_geojson", "report_pdf",
]);
