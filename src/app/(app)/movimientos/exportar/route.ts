import type { NextRequest } from "next/server";
import { exportCsv } from "@/server/services/movements";
import { requireCtx } from "@/server/session";
export async function GET(req: NextRequest) {
  const ctx = await requireCtx(), q = (k: string) => req.nextUrl.searchParams.get(k) ?? "";
  const csv = await exportCsv(ctx, { from: q("desde"), to: q("hasta"), type: q("tipo"), categoryId: q("categoria"), accountId: q("cuenta"), text: q("buscar"), noVouchers: q("vales") === "no" });
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="movimientos-${ctx.today}.csv"`, "Cache-Control": "no-store" } });
}
