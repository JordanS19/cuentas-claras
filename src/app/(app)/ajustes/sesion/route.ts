import { exportSession } from "@/server/services/snapshot";
import { requireCtx } from "@/server/session";
export async function GET() {
  const ctx = await requireCtx(), file = await exportSession(ctx.db, ctx.userId);
  return new Response(JSON.stringify(file), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="cuentas-claras-${ctx.today}.json"`, "Cache-Control": "no-store" } });
}
