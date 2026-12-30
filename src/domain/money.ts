/** Todo el dinero se maneja en centavos enteros. */
export class UserError extends Error {}

const MAX_CENTS = 100_000_000_000_00;

/** Convierte "1,234.50" o "$1234.5" a centavos. */
export function parseMoney(raw: unknown, { label = "El monto", allowZero = false, allowNegative = false } = {}): number {
  const text = String(raw ?? "").replace(/[$\s,]/g, "");
  if (!text) throw new UserError(`${label} es obligatorio.`);
  if (!/^-?\d*(\.\d{0,2})?$/.test(text) || !/\d/.test(text)) {
    throw new UserError(`${label} debe ser un número con máximo 2 decimales.`);
  }
  const negative = text.startsWith("-");
  const [whole = "", frac = ""] = text.replace("-", "").split(".");
  const cents = Number(whole || "0") * 100 + Number(frac.padEnd(2, "0"));
  if (cents > MAX_CENTS) throw new UserError(`${label} es demasiado grande.`);
  if (negative && cents > 0 && !allowNegative) throw new UserError(`${label} no puede ser negativo.`);
  if (cents === 0 && !allowZero) throw new UserError(`${label} debe ser mayor que cero.`);
  return negative && cents > 0 ? -cents : cents;
}

/** Redondea pesos (con decimales) a centavos enteros. */
export function pesosToCents(pesos: number): number {
  return Math.round(Number((pesos * 100).toFixed(6)));
}

// Formato propio en vez de Intl: Node y cada navegador traen versiones distintas de es-MX,
// y una diferencia mínima rompe la hidratación de React.
function group(value: number, minDigits: number, maxDigits: number): string {
  const [whole = "0", frac = ""] = Math.abs(value).toFixed(maxDigits).split(".");
  let decimals = frac;
  while (decimals.length > minDigits && decimals.endsWith("0")) decimals = decimals.slice(0, -1);
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (decimals ? `.${decimals}` : "");
}

export function formatMoney(cents: number, currency = "MXN"): string {
  return `${cents < 0 ? "−" : ""}${currency === "MXN" ? "$" : `${currency} `}${group(cents / 100, 2, 2)}`;
}

/** Para ejes de gráficas: $80 k, $1.2 M. */
export function formatCompact(cents: number): string {
  const pesos = cents / 100;
  if (pesos >= 1e6) return `$${group(pesos / 1e6, 0, 1)} M`;
  return pesos >= 1e3 ? `$${group(pesos / 1e3, 0, 1)} k` : `$${group(pesos, 0, 0)}`;
}

/** Valor listo para un campo de captura: 123450 -> "1234.50". */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function parsePercent(raw: unknown, label = "La tasa", max = 100): number {
  const text = String(raw ?? "").replace(/[%\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(text)) throw new UserError(`${label} debe ser un porcentaje de 0 o más.`);
  const value = Number(text);
  if (value > max) throw new UserError(`${label} no puede ser mayor que ${max}%.`);
  return value;
}

export function formatPercent(value: number, digits = 1): string {
  const text = group(value, 0, digits);
  return `${value < 0 && text !== "0" ? "−" : ""}${text}%`;
}
