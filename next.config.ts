import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite carga un binario WASM desde su propio paquete: no debe empaquetarse.
  serverExternalPackages: ["@electric-sql/pglite"],
  devIndicators: false,
};

export default config;
