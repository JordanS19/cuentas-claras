import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite carga un binario WASM desde su propio paquete: no debe empaquetarse.
  serverExternalPackages: ["@electric-sql/pglite"],
  devIndicators: false,
  // Los archivos de sesión y los CSV largos pasan de 1 MB, el límite de fábrica.
  experimental: { serverActions: { bodySizeLimit: "50mb" } },
};

export default config;
