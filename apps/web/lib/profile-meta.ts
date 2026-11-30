import type { Stage } from "./types";

// Metadados para o editor de perfis (W8): nome, unidade, explicação de uma linha e faixa segura.
// As faixas seguras são PROPOSTAS (a especificação só validou topografia_plana): calibrar em campo (docs/PENDENCIAS.md).
export interface ParamMeta { label: string; unit?: string; help: string; min?: number; max?: number; options?: string[] }

export const SECTIONS: { id: string; label: string; stages: Stage[] }[] = [
  { id: "alinhamento", label: "Alinhamento", stages: ["align", "optimize"] },
  { id: "nuvem", label: "Nuvem de pontos", stages: ["point_cloud"] },
  { id: "solo", label: "Classificação de solo", stages: ["classify_ground"] },
  { id: "mdt", label: "MDT", stages: ["dtm", "dsm"] },
  { id: "curvas", label: "Curvas de nível", stages: ["contours"] },
  { id: "ortomosaico", label: "Ortomosaico", stages: ["orthomosaic"] },
  { id: "indice", label: "Índice", stages: ["vegetation_index"] },
  { id: "exportacao", label: "Exportação", stages: ["export"] },
];

const Q = ["baixa", "media", "alta"];
export const PARAMS: Record<string, Record<string, ParamMeta>> = {
  align: {
    precisao: { label: "Precisão do alinhamento", help: "Mais alta = mais lento e mais preciso. Alta é o validado no piloto.", options: Q },
    preselecao_generica: { label: "Pré-seleção genérica", help: "Acha pares de fotos parecidas antes de casar os pontos." },
    preselecao_referencia: { label: "Pré-seleção por referência", help: "Usa a posição GPS das fotos para escolher os pares (“origem”)." },
    pontos_chave: { label: "Pontos-chave", unit: "pontos", help: "Máximo de pontos detectados por foto.", min: 10000, max: 80000 },
    pontos_ligacao: { label: "Pontos de ligação", unit: "pontos", help: "Máximo de pontos que ligam uma foto às vizinhas.", min: 1000, max: 12000 },
  },
  optimize: { ajustar: { label: "Parâmetros ajustados", help: "Coeficientes da câmera otimizados após o alinhamento." } },
  point_cloud: {
    qualidade: { label: "Qualidade", help: "Resolução dos mapas de profundidade: alta leva ~15 min em 100 fotos.", options: Q },
    filtragem: { label: "Filtragem", help: "Quanto ruído é removido da nuvem. Leve preserva detalhes.", options: ["leve", "moderada", "agressiva"] },
    calcular_confianca: { label: "Calcular confiança", help: "Guarda a confiança de cada ponto para limpar a nuvem depois." },
  },
  classify_ground: {
    max_angle_graus: { label: "Ângulo máximo", unit: "°", help: "Quanto o solo pode inclinar entre pontos vizinhos.", min: 5, max: 30 },
    max_distance_m: { label: "Distância máxima", unit: "m", help: "Altura acima do solo estimado em que um ponto ainda é solo.", min: 0.1, max: 2 },
    max_slope_graus: { label: "Declividade máxima", unit: "°", help: "Declividade máxima do terreno considerada.", min: 5, max: 45 },
    cell_size_m: { label: "Tamanho da célula", unit: "m", help: "Precisa ser maior que a maior construção da área.", min: 20, max: 200 },
  },
  dtm: {
    classes: { label: "Classes usadas", help: "Só a classe solo entra no MDT." },
    interpolacao: { label: "Interpolação", help: "Preenche buracos entre pontos de solo.", options: ["desativada", "ativada", "extrapolada"] },
    resolucao_m: { label: "Resolução", unit: "m", help: "Tamanho do pixel do MDT.", min: 0.02, max: 1 },
  },
  dsm: {
    interpolacao: { label: "Interpolação", help: "No MDS, extrapolada cobre as bordas.", options: ["desativada", "ativada", "extrapolada"] },
    resolucao_m: { label: "Resolução do MDS", unit: "m", help: "“auto” usa cerca de 2× o GSD (~3,6 cm no piloto)." },
  },
  contours: {
    intervalo_m: { label: "Intervalo entre curvas", unit: "m", help: "M5 · Diferença de altitude entre uma curva e outra.", min: 0.1, max: 10 },
    mestra_cada: { label: "Mestra a cada", unit: "curvas", help: "M9 · Uma curva mais grossa e rotulada a cada N intervalos.", min: 2, max: 10 },
    grade_m: { label: "Grade de trabalho", unit: "m", help: "M1 · Média em blocos para a escala da curva.", min: 0.1, max: 2 },
    janela_mediana_m: { label: "Janela dos calombos pequenos", unit: "m", help: "M2 · Vizinhança onde se procura o ponto que foge da mediana.", min: 1, max: 10 },
    limite_residuo_m: { label: "Limite do calombo pequeno", unit: "m", help: "M2 · Desvio máximo aceito em relação à mediana.", min: 0.05, max: 1 },
    janela_mediana2_m: { label: "Janela dos calombos grandes", unit: "m", help: "M2b · Vizinhança maior para poços e calombos de ~10 m.", min: 5, max: 30 },
    limite_residuo2_m: { label: "Limite do calombo grande", unit: "m", help: "M2b · Acima de ~0,4 m pode achatar valas e leiras reais.", min: 0.1, max: 1 },
    sigma_solo_m: { label: "Suavização no solo", unit: "m", help: "M3 · Suavização leve onde o solo está exposto.", min: 0.2, max: 3 },
    sigma_vegetacao_m: { label: "Suavização sob vegetação", unit: "m", help: "M3 · Suavização forte onde MDS − MDT é alto.", min: 1, max: 8 },
    altura_vegetacao_m: { label: "Altura de vegetação", unit: "m", help: "M3 · MDS − MDT acima disso é vegetação ou construção.", min: 0.3, max: 3 },
    borda_m: { label: "Faixa de borda", unit: "m", help: "M4 · Faixa removida na borda do voo.", min: 0, max: 10 },
    area_min_fechada_m2: { label: "Área mínima de curva fechada", unit: "m²", help: "M6 · Curva fechada menor que isso é removida (bolinhas).", min: 10, max: 500 },
    compr_min_aberta_m: { label: "Comprimento mínimo de fragmento", unit: "m", help: "M7 · Trecho aberto menor que isso é removido.", min: 3, max: 60 },
    tolerancia_simpl_m: { label: "Tolerância de simplificação", unit: "m", help: "M8 · Douglas-Peucker: quanto o traço pode se afastar do original.", min: 0.02, max: 0.5 },
    chaikin_iter: { label: "Iterações de suavização do traço", unit: "vezes", help: "M8 · Chaikin: arredonda os cantos da curva.", min: 0, max: 4 },
  },
  orthomosaic: {
    superficie: { label: "Superfície", help: "Modelo sobre o qual a imagem é projetada (MDS).", options: ["dsm"] },
    modo: { label: "Modo de mistura", help: "“mosaico” escolhe a melhor foto em cada ponto.", options: ["mosaico", "media"] },
    refinar_costura: { label: "Refinar linhas de costura", help: "Procura costuras menos visíveis entre fotos." },
    preencher_buracos: { label: "Preencher buracos", help: "Preenche falhas pequenas no ortomosaico." },
    pixel_m: { label: "Tamanho do pixel", unit: "m", help: "“auto” usa o GSD das fotos." },
  },
  vegetation_index: {
    indice: { label: "Índice", help: "VARI funciona com câmera RGB. NDVI exige câmera multiespectral." },
    formula: { label: "Fórmula", help: "Calculadora raster do Metashape (B1 = vermelho, B2 = verde, B3 = azul)." },
    faixa: { label: "Faixa de cores", help: "Paleta de −0,2 a 0,2 em 5 passos." },
  },
  export: {
    compressao: { label: "Compressão", help: "LZW reduz o arquivo sem perder qualidade.", options: ["LZW"] },
    tiled: { label: "Em blocos (tiled)", help: "Abre mais rápido em GIS e no navegador." },
    overviews: { label: "Pirâmides (overviews)", help: "Versões reduzidas para zoom rápido." },
    alfa: { label: "Canal alfa", help: "Transparência fora da área mapeada." },
    nodata_mde: { label: "Valor sem dado (MDE)", help: "Valor que marca pixels sem altitude.", min: -99999, max: 0 },
  },
};

export function outOfRange(meta: ParamMeta | undefined, value: unknown): boolean {
  if (!meta || typeof value !== "number") return false;
  return (meta.min !== undefined && value < meta.min) || (meta.max !== undefined && value > meta.max);
}
