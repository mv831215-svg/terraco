import Link from "next/link";
import { Pill, StatusPill } from "@/components/ui/pill";
import { cn } from "@/lib/cn";
import { cmPerPx, ha, km, num } from "@/lib/format";
import { JOB_STATUS, LICENSE, PROJECT_STATUS } from "@/lib/stages";
import type { CardStage, Showcase, StageState } from "@/lib/server/showcase";

export interface HeroMachine { name: string; license: string }

const PENDING = { label: "Pendente", tone: "neutral", icon: "clock" } as const;
const stateMeta = (s: StageState) => (s === "pending" ? PENDING : JOB_STATUS[s]);

/** Destaque da visão geral: sempre escuro, com a prévia do último levantamento ao fundo. A ação principal vem em `action`. */
export function Hero({ title, show, machine, action }: { title: string; show: Showcase | null; machine: HeroMachine | null; action: React.ReactNode }) {
  const word = title.toLocaleUpperCase("pt-BR");
  const long = word.length > 9;
  const p = show?.project;
  const facts = p ? [
    { value: p.photos_count ? num(p.photos_count) : "—", label: "Fotos" },
    { value: ha(p.area_ha), label: "Área estimada" },
    { value: cmPerPx(p.gsd_cm), label: "Resolução (GSD)" },
  ] : [];
  const license = machine ? LICENSE[machine.license] : null;
  return (
    <section data-theme="dark" aria-label="Destaque" className={cn("relative isolate flex min-h-[540px] flex-col justify-center overflow-hidden rounded-lg bg-bg p-6 text-text md:p-10", !show?.previewUrl && "hero-empty")}>
      {show?.previewUrl && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={show.previewUrl} alt="" className="absolute inset-0 -z-20 h-full w-full scale-150 object-cover" />
          <div aria-hidden className="hero-shade absolute inset-0 -z-10" />
        </>
      )}
      <p className="text-xs uppercase tracking-[0.35em] text-text-secondary">Mapeamento aéreo com drone</p>
      <p className={cn("hero-title my-2", long && "hero-title-long")}>
        {long ? word : <>{word.slice(0, -2)}<span className="hero-accent">{word.slice(-2)}</span></>}
      </p>
      <div className="flex flex-wrap items-end justify-between gap-8">
        <div className="max-w-md">
          <h2 className="mb-2 text-2xl font-medium">Do voo ao mapa pronto.</h2>
          <p className="mb-5 text-md text-text-secondary">Ortomosaico, modelo do terreno, curvas de nível limpas e índice de vegetação, processados no seu computador com o Agisoft Metashape.</p>
          {action}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {machine && license
              ? <Pill tone={license.tone} icon={license.icon}>{machine.name} conectada · {license.label}</Pill>
              : <><Pill tone="neutral" icon="circle-x">Nenhuma máquina online</Pill><Link href="/maquinas" className="text-sm">Ver máquinas</Link></>}
          </div>
        </div>
        <p aria-hidden className="hero-script hidden pb-6 text-center text-3xl xl:block">Seu voo,<br />seu mapa</p>
        {facts.length > 0 && (
          <dl className="flex flex-wrap gap-6 lg:min-w-[160px] lg:flex-col lg:gap-3">
            {facts.map((f) => (
              <div key={f.label} className="flex flex-col-reverse border-t border-border pt-2">
                <dt className="text-xs uppercase tracking-widest text-text-muted">{f.label}</dt>
                <dd className="text-2xl font-semibold">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

const CARDS: { stage: CardStage; title: string; text: string; art: string }[] = [
  { stage: "orthomosaic", title: "Ortomosaico", text: "Mapa em alta resolução", art: "art-ortho" },
  { stage: "dtm", title: "Modelo do terreno", text: "Relevo sem árvores", art: "art-terrain" },
  { stage: "contours", title: "Curvas de nível", text: "Curvas limpas", art: "art-contours" },
  { stage: "vegetation_index", title: "Vegetação", text: "Índice VARI em cores", art: "art-vegetation" },
];

/** Os quatro produtos do último levantamento, com o texto central entre eles. */
export function ProjectShowcase({ show }: { show: Showcase }) {
  const { project } = show;
  const card = (c: (typeof CARDS)[number]) => {
    const text = c.stage === "contours" && show.contours ? `${num(show.contours.depois)} curvas · ${km(show.contours.comprimento_km)}` : c.text;
    const image = c.stage === "orthomosaic" ? show.previewUrl : null;
    const lines = c.stage === "contours" ? show.contourPaths : [];
    return (
      <Link key={c.stage} href={`/projetos/${project.id}`} className={cn("relative isolate flex min-h-[250px] flex-col justify-between overflow-hidden rounded-lg border border-border p-3 text-text no-underline hover:border-brand", !image && !lines.length && c.art)}>
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="absolute inset-0 -z-20 h-full w-full scale-150 object-cover" />
        )}
        {lines.length > 0 && (
          <svg aria-hidden viewBox="0 0 1000 800" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 -z-20 h-full w-full bg-surface">
            {lines.map((d, i) => <path key={i} d={d} fill="none" className="stroke-brand" strokeWidth={5} />)}
          </svg>
        )}
        <div aria-hidden className="card-shade absolute inset-0 -z-10" />
        <span className="self-start rounded-full bg-bg"><StatusPill meta={stateMeta(show.stages[c.stage])} /></span>
        <span>
          <span className="block text-lg font-semibold">{c.title}</span>
          <span className="block text-xs text-text-secondary">{text}</span>
        </span>
      </Link>
    );
  };
  const [ortho, terrain, contours, vegetation] = CARDS.map(card);
  return (
    <section data-theme="dark" aria-label={`Último levantamento: ${project.name}`} className="mt-4 grid gap-3 rounded-lg bg-bg py-2 text-text sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1.35fr_1fr_1fr]">
      {ortho}
      {terrain}
      <div className="order-first flex flex-col items-center justify-center gap-3 px-3 py-4 text-center sm:col-span-2 xl:order-none xl:col-span-1">
        <p className="text-xs uppercase tracking-widest text-brand">Último levantamento</p>
        <h2 className="text-2xl font-semibold">Do campo à entrega,<br /><span className="text-brand">em um só lugar.</span></h2>
        <p className="text-sm text-text-secondary"><Link href={`/projetos/${project.id}`}>{project.name}</Link>{project.location_name ? ` · ${project.location_name}` : ""}</p>
        <StatusPill meta={PROJECT_STATUS[project.status]} />
        <div className="num flex h-[72px] w-[72px] items-center justify-center rounded-full border border-brand text-lg font-semibold text-brand shadow-focus">{show.done}/{show.total}</div>
        <p className="text-xs text-text-muted">etapas concluídas</p>
      </div>
      {contours}
      {vegetation}
    </section>
  );
}
