/** Último saldo capturado de una cuenta: su fecha y el instante en que se guardó, en milisegundos. */
export interface Captured { on: string; at: number }
/** Lo que decide si un movimiento cambia el saldo. `moves` null: por su fecha. */
export interface Effect { moves: boolean | null; since: number | null; created: number }

/**
 * ¿El movimiento cambia el saldo? Es la misma regla que aplica la consulta de cuentas. Sin `m` es uno nuevo.
 * Un «sí» vale hasta que se captura otro saldo: el nuevo ya lo incluye.
 */
export function movesBalance(date: string, saved: Captured, m?: Effect): boolean {
  if (m?.moves === false) return false;
  return date > saved.on || (date === saved.on && (!m || m.created > saved.at)) || (m?.moves === true && m.since !== null && m.since > saved.at);
}
