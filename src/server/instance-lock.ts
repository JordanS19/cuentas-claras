import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/**
 * Dos procesos sobre la misma base la dañan. Se aparta un socket local con el nombre de la carpeta:
 * el sistema lo libera aunque la app se cierre de golpe, a diferencia de un archivo de bloqueo.
 */
export async function lockInstance(dir: string): Promise<() => void> {
  const id = createHash("sha256").update(path.resolve(dir)).digest("hex").slice(0, 16);
  const address = process.platform === "win32" ? `\\\\.\\pipe\\cuentas-claras-${id}` : path.join(os.tmpdir(), `cc-${id}.sock`);
  const listen = () => new Promise<net.Server>((ok, fail) => {
    const server = net.createServer((s) => s.destroy());
    server.once("error", fail).listen(address, () => { server.unref(); ok(server); });
  });
  const alive = () => new Promise<boolean>((ok) => {
    const s = net.connect(address);
    s.once("connect", () => { s.destroy(); ok(true); }).once("error", () => ok(false));
  });
  try {
    const server = await listen();
    return () => server.close();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
    if (process.platform === "win32" || (await alive())) throw new Error("Cuentas Claras ya está abierta en otra terminal. Ciérrala antes de abrir otra, para no dañar tus datos.");
    await fs.rm(address, { force: true }); // Quedó de un cierre inesperado.
    const server = await listen();
    return () => server.close();
  }
}
