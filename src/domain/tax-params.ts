import { z } from "zod";
import { UserError } from "./money";

const bracket = z.object({ limiteInferior: z.number(), cuotaFija: z.number().min(0), tasa: z.number().min(0).max(100) });
const table = z.array(bracket).min(1).refine(
  (rows) => rows.every((r, i) => i === 0 || r.limiteInferior > rows[i - 1]!.limiteInferior),
  "los límites inferiores deben ir en aumento",
);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const fiscalFileSchema = z.object({
  tarifasIsr: z.record(z.string(), z.object({ fuente: z.string(), mensual: table, quincenal: table, semanal: table })),
  resico: z.array(z.object({ hasta: z.number().nullable(), tasa: z.number() })).refine((r) => r.at(-1)?.hasta === null, "el último renglón debe tener hasta: null"),
  imss: z.object({
    excedente3Uma: z.number(), enfermedadDinero: z.number(), gastosMedicosPensionados: z.number(),
    invalidezVida: z.number(), cesantiaVejez: z.number(), topeUma: z.number(),
  }),
  periodos: z.array(z.object({
    id: z.string(), vigenteDesde: date, vigenteHasta: date, umaDiaria: z.number().positive(),
    subsidioPctUma: z.number().min(0), subsidioLimiteMensual: z.number().min(0), salarioMinimoDiario: z.number().positive(),
    resicoTopeAnual: z.number().positive(), tarifas: z.string(), provisionales: z.array(z.string()),
  })).min(1),
});

export type FiscalFile = z.infer<typeof fiscalFileSchema>;
export type TaxBracket = z.infer<typeof bracket>;
export type FiscalPeriod = FiscalFile["periodos"][number] & {
  tarifa: FiscalFile["tarifasIsr"][string]; resico: FiscalFile["resico"]; imss: FiscalFile["imss"];
};

export function periodsOf(file: FiscalFile): FiscalPeriod[] {
  return file.periodos.map((p) => {
    const tarifa = file.tarifasIsr[p.tarifas];
    if (!tarifa) throw new Error(`No existe la tarifa "${p.tarifas}" en parametros-fiscales.json`);
    return { ...p, tarifa, resico: file.resico, imss: file.imss };
  });
}

export function periodFor(periods: FiscalPeriod[], month: string): FiscalPeriod {
  const day = `${month}-01`;
  const found = periods.find((p) => p.vigenteDesde <= day && day <= p.vigenteHasta);
  if (!found) throw new UserError("No hay parámetros fiscales capturados para ese mes.");
  return found;
}
