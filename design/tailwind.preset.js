// Uso no tailwind.config.ts: presets: [require("../design/tailwind.preset.js")]
// Nunca usar cores do Tailwind padrão (bg-green-600, text-gray-500...). Só as classes abaixo.
module.exports = {
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: { extend: {
    colors: {
      brand: { DEFAULT:"var(--brand)", hover:"var(--brand-hover)", fg:"var(--brand-fg)", subtle:"var(--brand-subtle)", "subtle-fg":"var(--brand-subtle-fg)", border:"var(--brand-border)" },
      accent: { DEFAULT:"var(--accent)", subtle:"var(--accent-subtle)", "subtle-fg":"var(--accent-subtle-fg)" },
      bg: "var(--bg)",
      side: { bg:"var(--side-bg)", "bg-end":"var(--side-bg-end)", hover:"var(--side-hover)", active:"var(--side-active)", "on-active":"var(--side-on-active)", text:"var(--side-text)", muted:"var(--side-muted)", border:"var(--side-border)", logo:"var(--side-logo)" },
      spray: { bg:"var(--spray-bg)", fg:"var(--spray-fg)" },
      surface: { DEFAULT:"var(--surface)", solid:"var(--surface-solid)", muted:"var(--surface-muted)", sunken:"var(--surface-sunken)" },
      border: { DEFAULT:"var(--border)", strong:"var(--border-strong)" },
      text: { DEFAULT:"var(--text)", secondary:"var(--text-secondary)", muted:"var(--text-muted)", disabled:"var(--text-disabled)" },
      success: { DEFAULT:"var(--success)", bg:"var(--success-bg)", border:"var(--success-border)" },
      warning: { DEFAULT:"var(--warning)", bg:"var(--warning-bg)", border:"var(--warning-border)" },
      danger:  { DEFAULT:"var(--danger)",  bg:"var(--danger-bg)",  border:"var(--danger-border)" },
      info:    { DEFAULT:"var(--info)",    bg:"var(--info-bg)",    border:"var(--info-border)" },
      running: { DEFAULT:"var(--running)", bg:"var(--running-bg)", border:"var(--running-border)" },
      map: { "contour-index":"var(--map-contour-index)", "contour-minor":"var(--map-contour-minor)", "contour-removed":"var(--map-contour-removed)", vegetation:"var(--map-vegetation)", spray:"var(--map-spray)", "spray-fill":"var(--map-spray-fill)", boundary:"var(--map-boundary)", "flight-edge":"var(--map-flight-edge)" },
    },
    fontFamily: { sans:["var(--font-sans)"], mono:["var(--font-mono)"] },
    fontSize: { xs:["12px","16px"], sm:["13px","18px"], md:["14px","20px"], lg:["16px","22px"], xl:["18px","24px"], "2xl":["22px","28px"], "3xl":
["28px","34px"] },
    borderRadius: { sm:"var(--radius-sm)", md:"var(--radius-md)", lg:"var(--radius-lg)" },
    boxShadow: { sm:"var(--shadow-sm)", md:"var(--shadow-md)", lg:"var(--shadow-lg)", focus:"var(--focus-ring)" },
    height: { control:"var(--h-control)", "control-sm":"var(--h-control-sm)" },
    width: { sidebar:"var(--sidebar-w)" },
  } },
};
