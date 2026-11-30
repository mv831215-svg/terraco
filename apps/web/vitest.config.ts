import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: { environment: "node", include: ["tests/**/*.test.ts"], pool: "forks" },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
      // "server-only" só existe para o Next barrar import no navegador; nos testes é um módulo vazio.
      "server-only": path.resolve(__dirname, "tests/stubs/server-only.ts"),
    },
  },
});
