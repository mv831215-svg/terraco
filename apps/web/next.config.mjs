/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  serverExternalPackages: [],
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
};
// Programa instalado: gera um servidor autocontido (apps/desktop/build.mjs define AEROMI_DESKTOP).
if (process.env.AEROMI_DESKTOP === "1") {
  nextConfig.output = "standalone";
  nextConfig.outputFileTracingRoot = process.env.AEROMI_TRACE_ROOT;
}
export default nextConfig;
