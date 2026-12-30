import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Brand } from "@/components/bits";
import { currentUser } from "@/server/session";
export default async function AccessLayout({ children }: { children: ReactNode }) {
  if (await currentUser()) redirect("/");
  return <main className="access"><Brand />{children}</main>;
}
