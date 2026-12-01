// Previsão do tempo para pulverizar (MET Norway, "locationforecast"): leitura da resposta e condições. Funções puras.
import rules from "./data/spray-weather.json";

export type Sky = "sun" | "partly" | "cloud" | "fog" | "drizzle" | "rain" | "storm";
export interface Conditions { temperature: number; humidity: number; wind_kmh: number; rain_mm: number; delta_t: number }
export interface Now extends Conditions { sky: Sky; label: string; wind_from: string | null; wind_deg: number | null; dew_point: number; cloud: number | null; pressure: number | null }
export interface Hour extends Conditions { time: string; hour: string; sky: Sky; label: string; problems: string[] }
export interface Day { date: string; weekday: string; min: number; max: number; wind_kmh: number; rain_mm: number; sky: Sky; label: string }
export interface Window { day: string; start: string; end: string }
export interface Forecast { now: Now; hours: Hour[]; window: Window | null; days: Day[] }

interface Instant { air_temperature?: number; relative_humidity?: number; wind_speed?: number; wind_from_direction?: number; cloud_area_fraction?: number; air_pressure_at_sea_level?: number }
interface Entry {
  time: string;
  data: { instant: { details: Instant }; next_1_hours?: Period; next_6_hours?: Period; next_12_hours?: { summary?: { symbol_code?: string } } };
}
interface Period { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } }

export function sky(symbol: string | undefined): { sky: Sky; label: string } {
  const s = symbol?.split("_")[0] ?? "";
  if (s.includes("thunder")) return { sky: "storm", label: "Trovoada" };
  if (s.includes("lightrain")) return { sky: "drizzle", label: "Chuva fraca" };
  if (s.includes("rain") || s.includes("sleet") || s.includes("snow")) return { sky: "rain", label: s.includes("showers") ? "Pancadas de chuva" : "Chuva" };
  if (s === "fog") return { sky: "fog", label: "Neblina" };
  if (s === "cloudy") return { sky: "cloud", label: "Nublado" };
  if (s === "partlycloudy") return { sky: "partly", label: "Parcialmente nublado" };
  if (s === "fair") return { sky: "partly", label: "Poucas nuvens" };
  if (s === "clearsky") return { sky: "sun", label: "Céu limpo" };
  return { sky: "cloud", label: "Sem informação" };
}

const WEEKDAY = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const FROM = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"];
export const windFrom = (deg: number) => FROM[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
const kmh = (ms: number) => ms * 3.6;

/** Ponto de orvalho (°C), fórmula de Magnus. */
export function dewPoint(t: number, rh: number): number {
  const g = Math.log(Math.max(rh, 1) / 100) + (17.62 * t) / (243.12 + t);
  return (243.12 * g) / (17.62 - g);
}
/** Delta T (°C): temperatura menos a de bulbo úmido (aproximação de Stull, 2011). Mede a evaporação das gotas. */
export function deltaT(t: number, rh: number): number {
  const wet = t * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) + Math.atan(t + rh) - Math.atan(rh - 1.676331)
    + 0.00391838 * rh ** 1.5 * Math.atan(0.023101 * rh) - 4.686035;
  return Math.max(0, t - wet);
}

const n = (v: number) => Math.round(v).toLocaleString("pt-BR");

/** Referência geral para pulverização (lib/data/spray-weather.json); a bula e o agrônomo mandam. */
export function sprayCheck(c: Conditions): string[] {
  // compara os mesmos números que aparecem na tela: nada de "10 km/h (até 10)" marcado como problema
  const wind = Math.round(c.wind_kmh), temperature = Math.round(c.temperature), humidity = Math.round(c.humidity), dt = Math.round(c.delta_t * 10) / 10;
  const problems: string[] = [];
  if (wind > rules.vento_max_kmh) problems.push(`vento forte, ${n(wind)} km/h (até ${n(rules.vento_max_kmh)})`);
  if (wind < rules.vento_min_kmh) problems.push(`vento quase parado, ${n(wind)} km/h (mínimo ${n(rules.vento_min_kmh)})`);
  if (temperature > rules.temperatura_max) problems.push(`calor, ${n(temperature)} °C (até ${n(rules.temperatura_max)})`);
  if (humidity < rules.umidade_min) problems.push(`ar seco, ${n(humidity)}% (mínimo ${n(rules.umidade_min)}%)`);
  if (dt < rules.delta_t_min || dt > rules.delta_t_max) problems.push(`Delta T ${dt.toLocaleString("pt-BR")} °C (de ${n(rules.delta_t_min)} a ${n(rules.delta_t_max)})`);
  if (c.rain_mm > rules.chuva_max_mm) problems.push("previsão de chuva");
  return problems;
}

/** ``lon`` define o fuso aproximado do talhão (o servidor pode estar em outro). */
export function parseForecast(raw: unknown, lon: number, now = Date.now()): Forecast | null {
  const series = (raw as { properties?: { timeseries?: Entry[] } })?.properties?.timeseries;
  if (!Array.isArray(series)) return null;
  const valid = series.filter((e) => Number.isFinite(e?.data?.instant?.details?.air_temperature) && !Number.isNaN(Date.parse(e.time)));
  const current = valid.filter((e) => Date.parse(e.time) <= now).at(-1) ?? valid[0];
  if (!current || now - Date.parse(current.time) > 12 * 36e5) return null; // previsão velha demais para decidir um voo
  const offset = Math.round(lon / 15) * 36e5;
  const localDate = (t: number) => new Date(t + offset).toISOString().slice(0, 10);
  const conditions = (e: Entry, period: Period | undefined): Conditions => {
    const i = e.data.instant.details;
    const temperature = i.air_temperature!, humidity = i.relative_humidity ?? 0;
    return { temperature, humidity, wind_kmh: kmh(i.wind_speed ?? 0), rain_mm: period?.details?.precipitation_amount ?? 0, delta_t: deltaT(temperature, humidity) };
  };
  const from = valid.indexOf(current);

  // hora a hora: só enquanto o serviço informa de hora em hora
  const hours: Hour[] = [];
  for (const e of valid.slice(from)) {
    if (!e.data.next_1_hours || hours.length >= 48) break;
    const c = conditions(e, e.data.next_1_hours);
    const local = new Date(Date.parse(e.time) + offset);
    hours.push({ ...c, ...sky(e.data.next_1_hours.summary?.symbol_code), time: e.time, hour: `${String(local.getUTCHours()).padStart(2, "0")}h`, problems: sprayCheck(c) });
  }
  // melhor janela: as primeiras duas horas (ou mais) seguidas sem nenhum problema
  let window: Window | null = null;
  for (let i = 0; i < hours.length - 1 && !window; i++) {
    if (hours[i].problems.length || hours[i + 1].problems.length) continue;
    let j = i + 1;
    while (j + 1 < hours.length && !hours[j + 1].problems.length && localDate(Date.parse(hours[j + 1].time)) === localDate(Date.parse(hours[i].time))) j++;
    const date = localDate(Date.parse(hours[i].time));
    const day = date === localDate(now) ? "hoje" : date === localDate(now + 864e5) ? "amanhã" : WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()];
    const end = new Date(Date.parse(hours[j].time) + offset + 36e5).getUTCHours();
    window = { day, start: hours[i].hour, end: `${String(end).padStart(2, "0")}h` };
  }

  const days = new Map<string, { min: number; max: number; wind: number; rain: number; symbol?: string; distance: number }>();
  let covered = 0; // a chuva de cada hora conta uma vez só
  for (const e of valid.slice(from)) {
    const t = Date.parse(e.time);
    const key = localDate(t);
    const day = days.get(key) ?? { min: Infinity, max: -Infinity, wind: 0, rain: 0, distance: Infinity };
    const i = e.data.instant.details;
    day.min = Math.min(day.min, i.air_temperature!);
    day.max = Math.max(day.max, i.air_temperature!);
    day.wind = Math.max(day.wind, kmh(i.wind_speed ?? 0));
    const period = e.data.next_1_hours ? { p: e.data.next_1_hours, h: 1 } : e.data.next_6_hours ? { p: e.data.next_6_hours, h: 6 } : null;
    if (period && t >= covered) { day.rain += period.p.details?.precipitation_amount ?? 0; covered = t + period.h * 36e5; }
    const symbol = (period?.p ?? e.data.next_12_hours)?.summary?.symbol_code;
    const distance = Math.abs(new Date(t + offset).getUTCHours() - 12); // o desenho do dia é o do meio-dia
    if (symbol && distance < day.distance) Object.assign(day, { symbol, distance });
    days.set(key, day);
  }

  const i = current.data.instant.details;
  const next = current.data.next_1_hours ?? current.data.next_6_hours;
  const base = conditions(current, next);
  return {
    now: {
      ...base, ...sky(next?.summary?.symbol_code),
      wind_deg: i.wind_from_direction ?? null, wind_from: i.wind_from_direction == null ? null : windFrom(i.wind_from_direction),
      dew_point: dewPoint(base.temperature, base.humidity), cloud: i.cloud_area_fraction ?? null, pressure: i.air_pressure_at_sea_level ?? null,
    },
    hours: hours.slice(0, 24), window,
    days: [...days].slice(0, 5).map(([date, v]) => ({ date, weekday: WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()], min: v.min, max: v.max, wind_kmh: v.wind, rain_mm: v.rain, ...sky(v.symbol) })),
  };
}
