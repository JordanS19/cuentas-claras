import fs from "node:fs/promises";
import path from "node:path";
import { type FiscalPeriod, fiscalFileSchema, periodsOf } from "@/domain/tax-params";

/** Se lee en cada petición para que editar el archivo no requiera publicar código. */
export async function fiscalPeriods(): Promise<FiscalPeriod[]> {
  const raw = await fs.readFile(path.join(process.cwd(), "config", "parametros-fiscales.json"), "utf8");
  return periodsOf(fiscalFileSchema.parse(JSON.parse(raw)));
}
