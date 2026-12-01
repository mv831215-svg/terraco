import type { Metadata, Viewport } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/800.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./globals.css";
import { PWA_THEME } from "@/lib/pwa";

export const metadata: Metadata = {
  title: "Aeromi", description: "Mapas prontos a partir de fotos de drone.",
  appleWebApp: { capable: true, title: "Aeromi", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: PWA_THEME };

// Tema claro por padrão; lembra a escolha do operador antes de pintar a tela (sem piscar).
const themeScript = `try{var t=localStorage.getItem('aeromi-tema');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
