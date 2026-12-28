import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Clareza · Análise de extratos",
  description: "Entenda seus gastos com análise de extratos e relatórios financeiros.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
