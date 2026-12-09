import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./base.css";

export const metadata: Metadata = {
  title: "Brunnenwege — Friedrichshain-Kreuzberg",
  description: "Fußwege zu Berliner Trinkbrunnen und zwei mögliche neue Standorte im Vergleich.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="de"><body>{children}</body></html>;
}
