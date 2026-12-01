import "server-only";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./db";
import { DomainError } from "./store";
import { parseForecast, type Forecast } from "../weather";

// Previsão do MET Norway, só depois que o operador liga e informa um contato (exigência do serviço).
// Vai para fora apenas a posição arredondada a cerca de 1 km. Resposta guardada por pelo menos 3 horas.
const API = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const MIN_AGE = 3 * 36e5;
const RETRY = 10 * 60e3;

interface Cached { fetched_at: number; expires: number; last_modified: string | null; data: unknown }
interface Settings { contact: string | null; cache: Record<string, Cached>; failed_at?: number }

const file = (orgId: string) => path.join(dataDir(), "weather", `${orgId}.json`);
function load(orgId: string): Settings {
  try { return { contact: null, cache: {}, ...(JSON.parse(fs.readFileSync(file(orgId), "utf8")) as Partial<Settings>) }; } catch { return { contact: null, cache: {} }; }
}
function save(orgId: string, s: Settings) {
  fs.mkdirSync(path.dirname(file(orgId)), { recursive: true });
  const tmp = `${file(orgId)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, file(orgId));
}

/** E-mail ou endereço de site, sem espaços nem quebras de linha (vai no cabeçalho do pedido). */
export function validContact(v: string): boolean {
  const s = v.trim();
  return s.length >= 6 && s.length <= 100 && /^[\x21-\x7e]+$/.test(s) && (/^[^@/]+@[^@/]+\.[^@/]+$/.test(s) || /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s));
}
export function setContact(orgId: string, contact: string | null) {
  if (contact !== null && !validContact(contact)) throw new DomainError("Informe um e-mail ou o endereço de um site (ex.: nome@empresa.com.br).");
  save(orgId, { contact: contact?.trim() ?? null, cache: {} });
}
export const weatherEnabled = (orgId: string) => Boolean(load(orgId).contact);

export interface WeatherResult { forecast: Forecast | null; updated_at: string | null; error: string | null }

export async function weather(orgId: string, lat: number, lon: number, now = Date.now(), request: typeof fetch = fetch): Promise<WeatherResult> {
  const settings = load(orgId);
  if (!settings.contact) return { forecast: null, updated_at: null, error: null };
  const [la, lo] = [lat.toFixed(2), lon.toFixed(2)];
  const key = `${la},${lo}`;
  let cached: Cached | undefined = settings.cache[key];
  let error: string | null = null;
  const stale = !cached || now >= Math.max(cached.expires, cached.fetched_at + MIN_AGE);
  if (stale && now - (settings.failed_at ?? 0) >= RETRY) {
    try {
      const r = await request(`${API}?lat=${la}&lon=${lo}`, {
        headers: { "User-Agent": `Aeromi/0.3 ${settings.contact}`, ...(cached?.last_modified ? { "If-Modified-Since": cached.last_modified } : {}) },
        signal: AbortSignal.timeout(8000), cache: "no-store",
      });
      if (r.status === 403) throw new Error("O serviço recusou o pedido. Confira o contato informado.");
      if (r.status !== 304 && !r.ok) throw new Error("O serviço de meteorologia não respondeu.");
      const data: unknown = r.status === 304 && cached ? cached.data : await r.json();
      cached = { fetched_at: now, expires: Date.parse(r.headers.get("expires") ?? "") || now, last_modified: r.headers.get("last-modified") ?? cached?.last_modified ?? null, data };
      save(orgId, { contact: settings.contact, cache: { [key]: cached } });
    } catch (e) {
      error = e instanceof Error && e.message.startsWith("O serviço") ? e.message : "Sem conexão com o serviço de meteorologia.";
      save(orgId, { ...settings, failed_at: now });
    }
  } else if (stale) {
    error = "Sem conexão com o serviço de meteorologia.";
  }
  const forecast = cached ? parseForecast(cached.data, lon, now) : null;
  return { forecast, updated_at: cached ? new Date(cached.fetched_at).toISOString() : null, error: forecast ? error : error ?? "Ainda não há previsão." };
}
