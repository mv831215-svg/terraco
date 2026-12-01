import { beforeEach, describe, expect, it } from "vitest";
import { setContact, validContact, weather, weatherEnabled } from "@/lib/server/weather";
import { deltaT, dewPoint, parseForecast, sky, sprayCheck, windFrom } from "@/lib/weather";
import { freshDb } from "./helpers";

const NOW = Date.parse("2026-12-01T16:30:00Z"); // 12:30 em Boa Vista
const hour = (h: number, t: number, wind: number, rain: number, symbol = "partlycloudy_day") => ({
  time: new Date(Date.parse("2026-12-01T16:00:00Z") + h * 36e5).toISOString(),
  data: { instant: { details: { air_temperature: t, relative_humidity: 60, wind_speed: wind } }, next_1_hours: { summary: { symbol_code: symbol }, details: { precipitation_amount: rain } } },
});
// 30 horas seguidas e depois um ponto de 6 em 6 horas
const sample = { properties: { timeseries: [
  ...Array.from({ length: 30 }, (_, h) => hour(h, h === 2 ? 33 : 28, h === 3 ? 5 : 2, h < 2 ? 0.5 : 0)),
  { time: "2026-12-03T00:00:00.000Z", data: { instant: { details: { air_temperature: 25, relative_humidity: 80, wind_speed: 1 } }, next_6_hours: { summary: { symbol_code: "rain" }, details: { precipitation_amount: 6 } } } },
] } };

describe("previsão para pulverizar", () => {
  it("lê o agora, converte o vento para km/h e junta os dias no fuso do talhão", () => {
    const f = parseForecast(sample, -60.71, NOW)!;
    expect(f.now.temperature).toBe(28);
    expect(f.now.wind_kmh).toBeCloseTo(7.2);
    expect(f.now.rain_mm).toBe(0.5);
    expect(f.days[0]).toMatchObject({ date: "2026-12-01", weekday: "Ter", max: 33 });
    expect(f.days[0].wind_kmh).toBeCloseTo(18);
    expect(f.days[0].rain_mm).toBeCloseTo(1);
    expect(f.days.at(-1)!.rain_mm).toBe(6); // 00:00 UTC ainda é dia 2 em Boa Vista
    expect(f.days.at(-1)!.date).toBe("2026-12-02");
  });
  it("recusa resposta vazia, estranha ou velha", () => {
    expect(parseForecast({}, 0, NOW)).toBeNull();
    expect(parseForecast(sample, -60.71, NOW + 10 * 864e5)).toBeNull();
    expect(sky("heavyrainandthunder").sky).toBe("storm");
    expect(sky("fair_day").label).toBe("Poucas nuvens");
  });
  it("aponta o que atrapalha a aplicação", () => {
    const base = { temperature: 27, humidity: 70, wind_kmh: 6, rain_mm: 0, delta_t: 4 };
    expect(sprayCheck(base)).toEqual([]);
    expect(sprayCheck({ wind_kmh: 18, temperature: 34, humidity: 40, rain_mm: 2, delta_t: 10 })).toHaveLength(5);
    expect(sprayCheck({ ...base, wind_kmh: 1 })[0]).toMatch(/quase parado/);
  });
  it("calcula Delta T, ponto de orvalho e a direção do vento", () => {
    expect(deltaT(30, 50)).toBeCloseTo(7.7, 0);
    expect(deltaT(25, 100)).toBeLessThan(0.5);
    expect(dewPoint(30, 50)).toBeCloseTo(18.4, 0);
    expect([windFrom(0), windFrom(44), windFrom(270), windFrom(359)]).toEqual(["norte", "nordeste", "oeste", "norte"]);
  });
  it("acha a primeira janela de duas horas seguidas sem problema", () => {
    const f = parseForecast(sample, -60.71, NOW)!; // 12h e 13h chovem, 14h está quente, 15h venta demais
    expect(f.hours).toHaveLength(24);
    expect(f.hours[0].hour).toBe("12h");
    expect(f.hours[0].problems).toContain("previsão de chuva");
    expect(f.window).toEqual({ day: "hoje", start: "16h", end: "00h" });
  });
});

describe("consulta ao serviço", () => {
  beforeEach(() => { freshDb(); });
  it("não consulta nada antes de ligar; contato inválido não liga", async () => {
    let calls = 0;
    const spy = (async () => { calls++; return new Response("{}"); }) as typeof fetch;
    expect((await weather("o1", 2.869, -60.712, NOW, spy)).forecast).toBeNull();
    expect(calls).toBe(0);
    expect(() => setContact("o1", "sem contato")).toThrow(/e-mail/);
    expect(validContact("a@b.com\r\nX: 1")).toBe(false);
    expect(validContact("nome@empresa.com.br")).toBe(true);
    expect(validContact("empresa.com.br")).toBe(true);
    expect(weatherEnabled("o1")).toBe(false);
  });
  it("manda só a posição arredondada, identifica-se, guarda por 3 horas e aguenta ficar sem internet", async () => {
    setContact("o1", "nome@empresa.com.br");
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const ok = (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string> });
      return new Response(JSON.stringify(sample), { headers: { "last-modified": "Tue, 01 Dec 2026 15:00:00 GMT" } });
    }) as unknown as typeof fetch;
    expect((await weather("o1", 2.86912, -60.71234, NOW, ok)).forecast!.days.length).toBeGreaterThan(1);
    expect(seen[0].url).toBe("https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=2.87&lon=-60.71");
    expect(seen[0].headers["User-Agent"]).toBe("Aeromi/0.3 nome@empresa.com.br");
    await weather("o1", 2.86912, -60.71234, NOW + 36e5, ok);
    expect(seen).toHaveLength(1);
    const offline = (async () => { throw new Error("ENOTFOUND"); }) as unknown as typeof fetch;
    const r = await weather("o1", 2.86912, -60.71234, NOW + 4 * 36e5, offline);
    expect(r.error).toMatch(/Sem conexão/);
    expect(r.forecast).not.toBeNull();
    await weather("o1", 2.86912, -60.71234, NOW + 4 * 36e5 + 60e3, ok); // logo depois de falhar, espera
    expect(seen).toHaveLength(1);
    await weather("o1", 2.86912, -60.71234, NOW + 5 * 36e5, ok);
    expect(seen).toHaveLength(2);
    expect(seen[1].headers["If-Modified-Since"]).toBe("Tue, 01 Dec 2026 15:00:00 GMT");
  });
});
