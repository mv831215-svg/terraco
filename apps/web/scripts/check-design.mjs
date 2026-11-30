// Regras 1 e 3 do CLAUDE.md: nada de cor escrita à mão nem classes de cor do Tailwind padrão nos componentes.
import fs from "node:fs";
import path from "node:path";

const roots = ["app", "components"];
const forbiddenClass = /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|accent|shadow|decoration|placeholder)-(?:gray|green|slate|zinc|neutral|stone|red|blue|amber|yellow|orange|emerald|teal|cyan|sky|indigo|violet|purple|pink|rose|lime|fuchsia|white|black)(?:-\d{2,3})?\b/;
const hex = /#[0-9a-fA-F]{3,8}\b/;
const rgba = /\brgba?\(\s*\d/;
let bad = 0;
function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.(tsx|ts|css)$/.test(f.name) && !p.endsWith("globals.css")) {
      fs.readFileSync(p, "utf8").split("\n").forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        const code = line.replace(/"(?:[^"\\]|\\.)*#(?:[0-9a-fA-F]{6})[^"]*"\s*(?=[,)])/g, (m) => (m.includes("placeholder") ? "" : m));
        if (forbiddenClass.test(line) || (hex.test(code) && !/placeholder=|href="#|\b(?:id|aria-controls|htmlFor)="[^"]*#/.test(line) && !/#RRGGBB|#0E7C66|href=\{?`?#/.test(line)) || rgba.test(line)) {
          console.error(`${p}:${i + 1}: cor escrita à mão ou classe de cor padrão → ${line.trim().slice(0, 120)}`);
          bad++;
        }
      });
    }
  }
}
roots.forEach((r) => fs.existsSync(r) && walk(r));
if (bad) { console.error(`\n${bad} violação(ões) do design system.`); process.exit(1); }
console.log("Design system: nenhuma cor escrita à mão.");
