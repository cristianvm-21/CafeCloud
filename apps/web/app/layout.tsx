import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "CaféCloud · El Patio del Café",
  description: "Acceso para el equipo de El Patio del Café",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-PE">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
