import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/public-sans";
import "./globals.css";
import { Toaster } from "@/components/ui";

export const metadata: Metadata = { title: { default: "Cuentas Claras", template: "%s | Cuentas Claras" }, description: "Tu dinero, tus presupuestos y tus metas en un solo lugar." };
export const viewport: Viewport = { themeColor: "#8E0F49" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="es-MX"><body>{children}<Toaster /></body></html>;
}
