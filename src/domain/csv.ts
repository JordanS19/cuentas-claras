import { type ISODate, isISODate } from "./dates";
import { UserError, parseMoney } from "./money";

/** Lee CSV con comillas y saltos de línea; detecta coma, punto y coma o tabulador. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const head = clean.slice(0, clean.search(/\r?\n|$/));
  const sep = [",", ";", "\t"].map((s) => [s, head.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (clean[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  return rows;
}

export type RowType = "gasto" | "ingreso" | "traspaso";
export interface CsvMovement {
  line: number; date: ISODate; type: RowType; amount: number; received: number | null; currency: string;
  category: string; from: string; to: string; description: string; merchant: string; paymentMethod: string;
}
export interface CsvResult { rows: CsvMovement[]; errors: { line: number; message: string }[] }

export const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
const COLUMNS: Record<string, string[]> = {
  date: ["fecha", "date", "fecha de operacion"], type: ["tipo", "type"], amount: ["monto", "importe", "cantidad", "amount"], charge: ["cargo", "cargos", "retiro", "retiros"], credit: ["abono", "abonos", "deposito", "depositos"],
  received: ["monto recibido"], currency: ["moneda", "divisa"], category: ["categoria", "category"], from: ["desde", "origen de fondos"], to: ["hacia", "destino"], account: ["cuenta", "account"],
  description: ["descripcion", "concepto", "description", "detalle"], merchant: ["comercio", "establecimiento"], paymentMethod: ["metodo de pago", "forma de pago"],
};
const TYPES: Record<string, RowType> = { gasto: "gasto", egreso: "gasto", cargo: "gasto", ingreso: "ingreso", abono: "ingreso", deposito: "ingreso", traspaso: "traspaso", transferencia: "traspaso" };
const MAX_ROWS = 20_000;

/** Acepta 1,234.50, $1234.5, (50) y 12,5 con coma decimal. */
function amountOf(raw: string): number {
  let t = raw.replace(/[$\s\u00a0]/g, "").replace(/^MXN/i, "").replace("−", "-");
  const negative = /^\(.*\)$/.test(t) || t.startsWith("-");
  t = t.replace(/[()+-]/g, "");
  if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(",", ".");
  else if (t.includes(",") && !/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) throw new UserError(`No entendimos el monto «${raw}».`);
  const cents = parseMoney(t);
  return negative ? -cents : cents;
}

export function readMovements(text: string): CsvResult {
  const table = parseCsv(text);
  const index: Record<string, number> = {};
  const head = table.slice(0, 15).findIndex((r) => {
    const names = r.map(plain), at = (k: string) => names.findIndex((n) => COLUMNS[k]!.includes(n));
    if (at("date") < 0 || (at("amount") < 0 && at("charge") < 0 && at("credit") < 0)) return false;
    for (const k of Object.keys(COLUMNS)) index[k] = at(k);
    return true;
  });
  if (head < 0) throw new UserError("No encontramos las columnas. El archivo necesita al menos «Fecha» y «Monto» en el primer renglón.");
  const body = table.slice(head + 1).map((cells, i) => ({ cells, line: head + i + 2 })).filter((r) => r.cells.some((c) => c.trim()));
  if (!body.length) throw new UserError("El archivo no tiene movimientos.");
  if (body.length > MAX_ROWS) throw new UserError(`El archivo tiene más de ${MAX_ROWS.toLocaleString("en-US")} movimientos. Divídelo en partes.`);
  // Al exportar se antepone un apóstrofo a lo que Excel leería como fórmula; aquí se quita.
  const get = (r: string[], k: string) => (index[k]! < 0 ? "" : (r[index[k]!] ?? "")).trim().replace(/^'(?=[=+\-@])/, "");

  // 03/04/2026 es ambiguo: se decide con todo el archivo, y ante la duda es día/mes.
  const slashed = body.map((r) => get(r.cells, "date").match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/)).filter((m) => m !== null);
  const monthFirst = slashed.some((m) => Number(m[2]) > 12) && !slashed.some((m) => Number(m[1]) > 12);
  const dateOf = (raw: string): ISODate => {
    const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/), local = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
    const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[monthFirst ? 1 : 2], local[monthFirst ? 2 : 1]] : [];
    const date = y ? `${y}-${m!.padStart(2, "0")}-${d!.padStart(2, "0")}` : "";
    if (!isISODate(date) || date < "1970-01-01" || date > "2100-12-31") throw new UserError(raw ? `No entendimos la fecha «${raw}».` : "Falta la fecha.");
    return date;
  };

  const out: CsvResult = { rows: [], errors: [] };
  for (const { cells, line } of body) {
    try {
      const charge = get(cells, "charge"), credit = get(cells, "credit"), hasAmount = get(cells, "amount");
      const isZero = (s: string) => /^[$\s0.,-]*$/.test(s);
      let signed: number;
      if (hasAmount) signed = amountOf(hasAmount);
      else if (!isZero(charge)) signed = -Math.abs(amountOf(charge));
      else if (!isZero(credit)) signed = Math.abs(amountOf(credit));
      else throw new UserError("Falta el monto.");
      const named = plain(get(cells, "type")), type = named ? TYPES[named] : signed < 0 ? "gasto" : "ingreso";
      if (!type) throw new UserError(`No conocemos el tipo «${get(cells, "type")}». Usa gasto, ingreso o traspaso.`);
      const account = get(cells, "account"), received = get(cells, "received");
      out.rows.push({
        line, date: dateOf(get(cells, "date")), type, amount: Math.abs(signed), received: received ? Math.abs(amountOf(received)) : null, currency: get(cells, "currency").toUpperCase() || "MXN",
        category: get(cells, "category").slice(0, 40), from: get(cells, "from") || (type === "gasto" ? account : ""), to: get(cells, "to") || (type === "ingreso" ? account : ""),
        description: get(cells, "description").slice(0, 200), merchant: get(cells, "merchant").slice(0, 100), paymentMethod: get(cells, "paymentMethod").slice(0, 40),
      });
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      out.errors.push({ line, message: e.message });
    }
  }
  return out;
}
