import type { Config } from "tailwindcss";

// Cores, fontes, espaços e raios só pelos tokens do design system (regra 1): o preset já lê design/tokens.css.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const preset = require("../../design/tailwind.preset.js");

const config: Config = {
  presets: [preset],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  // O preset só estende o tema; zera as paletas padrão para ninguém usar bg-green-600 por engano.
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
    },
  },
};
export default config;
