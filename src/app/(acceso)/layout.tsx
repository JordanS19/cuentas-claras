import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { currentUser } from "@/server/session";
export default async function AccessLayout({ children }: { children: ReactNode }) {
  if (await currentUser()) redirect("/");
  return <main className="access"><p className="brand">Cuentas Claras</p>{children}</main>;
}
