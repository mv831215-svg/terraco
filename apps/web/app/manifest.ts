import type { MetadataRoute } from "next";
import { PWA_BACKGROUND, PWA_THEME } from "@/lib/pwa";

// Permite "Adicionar à Tela de Início" no iPhone e no Android: abre como um aplicativo, sem a barra do navegador.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Aeromi", short_name: "Aeromi", description: "Mapas prontos a partir de fotos de drone.", lang: "pt-BR",
    start_url: "/", scope: "/", display: "standalone", orientation: "any", background_color: PWA_BACKGROUND, theme_color: PWA_THEME,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
