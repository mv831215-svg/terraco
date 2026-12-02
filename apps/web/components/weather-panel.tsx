"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { Pill } from "@/components/ui/pill";
import { CircleCheck, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSun, Droplet, Gauge, MapPin, SunIcon, Thermometer, TriangleAlert, Waves, Wind } from "@/components/ui/icons";
import { IconTile, type Tone } from "@/components/ui/stat";
import { num } from "@/lib/format";
import { sprayCheck, type Forecast, type Sky } from "@/lib/weather";

const ICON = { sun: SunIcon, partly: CloudSun, cloud: Cloud, fog: CloudFog, drizzle: CloudDrizzle, rain: CloudRain, storm: CloudLightning } as const;
function SkyIcon({ sky, size }: { sky: Sky; size: number }) {
  const Icon = ICON[sky];
  return <Icon size={size} aria-hidden className={sky === "sun" || sky === "partly" ? "text-accent" : "text-info"} />;
}
interface State { enabled: boolean; place: string | null; forecast?: Forecast | null; updated_at?: string | null; error?: string | null }

function Metric({ icon, tone, label, value, note }: { icon: React.ReactNode; tone: Tone; label: string; value: string; note?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-border p-3">
      <IconTile tone={tone} size="sm">{icon}</IconTile>
      <div className="min-w-0">
        <dt className="text-xs text-text-muted">{label}</dt>
        <dd className="num text-lg font-semibold">{value}</dd>
        {note && <dd className="truncate text-xs text-text-secondary">{note}</dd>}
      </div>
    </div>
  );
}

/** Painel do tempo no talhão: agora, hora a hora, melhor janela para pulverizar e os próximos dias. */
export function WeatherPanel() {
  const [state, setState] = useState<State | null>(null);
  const [contact, setContactText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/weather", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setState(await r.json()); else setProblem("Não consegui consultar a previsão.");
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 30 * 60e3); return () => clearInterval(t); }, [load]);
  const change = async (value: string | null) => {
    setBusy(true); setProblem("");
    const r = await fetch("/api/weather", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact: value }) }).catch(() => null);
    if (r?.ok) await load(); else setProblem((await r?.json().catch(() => null))?.error ?? "Não consegui salvar.");
    setBusy(false);
  };
  const f = state?.forecast;
  const problems = f ? sprayCheck(f.now) : [];
  const n1 = (v: number) => num(v, 1);

  return (
    <Card className="mb-4">
      <CardTitle action={state?.enabled ? <Button size="sm" variant="ghost" onClick={() => change(null)} disabled={busy}>Desligar</Button> : undefined}>
        <span className="flex flex-wrap items-center gap-x-3">Tempo no talhão
          {state?.place && <span className="flex items-center gap-1 text-sm font-normal text-text-muted"><MapPin size={14} aria-hidden />{state.place}</span>}</span>
      </CardTitle>
      {!state ? <p role="status" className="py-4 text-sm text-text-muted">{problem || "Consultando…"}</p>
        : !state.enabled ? (
          <form className="grid gap-4 lg:grid-cols-[1fr_minmax(280px,420px)]" onSubmit={(e) => { e.preventDefault(); void change(contact); }}>
            <p className="text-sm text-text-secondary">Temperatura, umidade, vento, chuva, Delta T e a melhor hora para pulverizar. Precisa de internet e envia a posição aproximada do talhão (cerca de 1 km) ao instituto meteorológico da Noruega (MET Norway), que é gratuito.</p>
            <div className="flex flex-col gap-2">
              <label htmlFor="wx-contact" className="text-sm font-medium">Seu e-mail ou site (o serviço exige um contato)</label>
              <div className="flex flex-wrap gap-2">
                <Input id="wx-contact" className="min-w-0 flex-1" value={contact} onChange={(e) => setContactText(e.target.value)} placeholder="nome@empresa.com.br" />
                <Button type="submit" disabled={busy || !contact.trim()}>Ligar previsão</Button>
              </div>
              <p className="text-xs text-text-muted">O contato vai junto com cada consulta ao MET Norway e a mais ninguém.</p>
            </div>
          </form>
        ) : !state.place ? <p className="py-4 text-sm text-text-secondary">A previsão aparece quando o primeiro mapa ficar pronto.</p>
          : !f ? <p role="status" className="py-4 text-sm text-text-secondary">{state.error}</p> : (
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 xl:grid-cols-[260px_minmax(0,1fr)]">
                <div className="flex flex-col justify-center gap-3 rounded-md bg-surface-sunken p-4">
                  <div className="flex items-center gap-4">
                    <SkyIcon sky={f.now.sky} size={60} />
                    <div><div className="num text-3xl font-semibold">{num(f.now.temperature)} °C</div><div className="text-sm text-text-muted">{f.now.label}</div></div>
                  </div>
                  <Pill tone={problems.length ? "warning" : "success"} icon={problems.length ? "triangle-alert" : "circle-check"} className="h-auto justify-center py-1">{problems.length ? "Atenção para pulverizar" : "Condições favoráveis agora"}</Pill>
                  {problems.length > 0 && <p className="text-xs text-text-secondary">{problems.join(" · ")}</p>}
                  <p className="text-sm">
                    <span className="block text-xs text-text-muted">Melhor janela para pulverizar</span>
                    <span className="font-semibold">{f.window ? `${f.window.day}, das ${f.window.start} às ${f.window.end}` : "nenhuma nas próximas 48 horas"}</span>
                  </p>
                </div>
                <dl className="grid grid-cols-2 content-start gap-2 sm:gap-3 lg:grid-cols-4">
                  <Metric tone="blue" icon={<Droplet size={19} />} label="Umidade do ar" value={`${num(f.now.humidity)}%`} />
                  <Metric tone="green" icon={<Wind size={19} />} label="Vento" value={`${num(f.now.wind_kmh)} km/h`} note={f.now.wind_from ? `vindo do ${f.now.wind_from}` : undefined} />
                  <Metric tone="blue" icon={<CloudRain size={19} />} label="Chuva na próxima hora" value={`${n1(f.now.rain_mm)} mm`} />
                  <Metric tone="amber" icon={<Thermometer size={19} />} label="Delta T" value={`${n1(f.now.delta_t)} °C`} note="ideal de 2 a 8" />
                  <Metric tone="blue" icon={<Waves size={19} />} label="Ponto de orvalho" value={`${n1(f.now.dew_point)} °C`} />
                  <Metric tone="green" icon={<Cloud size={19} />} label="Nuvens" value={f.now.cloud == null ? "—" : `${num(f.now.cloud)}%`} />
                  <Metric tone="amber" icon={<Gauge size={19} />} label="Pressão" value={f.now.pressure == null ? "—" : `${num(f.now.pressure)} hPa`} />
                  <Metric tone="amber" icon={<SunIcon size={19} />} label="Máxima e mínima" value={f.days[0] ? `${num(f.days[0].max)}° / ${num(f.days[0].min)}°` : "—"} note="resto do dia" />
                </dl>
              </div>

              <div>
                <h4 className="mb-2 text-sm font-semibold">Próximas 24 horas</h4>
                <div className="overflow-x-auto pb-1">
                  <ol className="flex gap-2">
                    {f.hours.map((h) => (
                      <li key={h.time} title={h.problems.length ? h.problems.join(" · ") : "Condições favoráveis"}
                        className={`relative flex min-w-[76px] flex-1 flex-col items-center gap-1 rounded-md border p-2 ${h.problems.length ? "border-border" : "border-success-border bg-success-bg"}`}>
                        <span className="num text-xs text-text-secondary">{h.hour}</span>
                        <SkyIcon sky={h.sky} size={20} /><span className="sr-only">{h.label}</span>
                        <span className="num text-sm font-semibold">{num(h.temperature)}°</span>
                        <span className="num text-xs text-text-muted"><span className="sr-only">umidade </span>{num(h.humidity)}%</span>
                        <span className="num text-xs text-text-muted"><span className="sr-only">vento </span>{num(h.wind_kmh)} km/h</span>
                        <span className={`flex items-center gap-1 text-xs font-medium ${h.problems.length ? "text-warning" : "text-success"}`}>
                          {h.problems.length ? <TriangleAlert size={12} aria-hidden /> : <CircleCheck size={12} aria-hidden />}{h.problems.length ? "Evite" : "Boa"}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-sm font-semibold">Próximos dias</h4>
                <ul className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {f.days.map((d) => (
                    <li key={d.date} className="flex items-center gap-3 rounded-md border border-border p-3">
                      <SkyIcon sky={d.sky} size={28} />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{d.weekday} <span className="num">{num(d.max)}° / {num(d.min)}°</span></div>
                        <div className="truncate text-xs text-text-secondary">{d.label}</div>
                        <div className="num text-xs text-text-muted">vento {num(d.wind_kmh)} km/h · {num(d.rain_mm)} mm</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="text-xs text-text-muted">Dados: <a href="https://api.met.no" target="_blank" rel="noreferrer">MET Norway</a>, para uma área de alguns quilômetros, não para o ponto exato. “Boa” é uma referência geral; siga a bula e o agrônomo e confira o vento no local.{state.error ? ` ${state.error}` : ""}</p>
            </div>
          )}
      {state && problem && <p role="alert" className="mt-2 text-xs text-danger">{problem}</p>}
    </Card>
  );
}
