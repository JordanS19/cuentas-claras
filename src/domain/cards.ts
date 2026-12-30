import { type ISODate, addMonths, monthStart } from "./dates";

/** El día `day` del mes de `date`; en meses cortos, el último. */
export const dayInMonth = (day: number, date: ISODate, months = 0): ISODate => addMonths(monthStart(date), months, day);
/** Primera fecha con ese día, desde `from` incluida. */
export function nextOn(day: number, from: ISODate): ISODate {
  const d = dayInMonth(day, from);
  return d >= from ? d : dayInMonth(day, from, 1);
}
/** Primera fecha con ese día, después de `from`. */
export function nextAfter(day: number, from: ISODate): ISODate {
  const d = dayInMonth(day, from);
  return d > from ? d : dayInMonth(day, from, 1);
}
/** Último corte ya cerrado: el del día de hoy todavía recibe compras. */
export function lastBefore(day: number, today: ISODate): ISODate {
  const d = dayInMonth(day, today);
  return d < today ? d : dayInMonth(day, today, -1);
}
