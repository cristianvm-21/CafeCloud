"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Register } from "./register";
import { Orders } from "./orders";
import { Dashboard } from "./dashboard";
import { AdminCatalog } from "./admin-catalog";
import { OrderDetail } from "./order-detail";
import { fullName, storeLocation } from "./names";

export type Profile = { id: string; name: string; last_name: string; role: "employee" | "admin"; store_id: string | null };
export type Store = { id: string; code: string; name: string; address: string };
export type Api = (route: string, init?: RequestInit) => Promise<Response>;
export type View = "cashier" | "kitchen" | "history" | "dashboard" | "admin-catalog";

export function Workspace({ profile, stores, token, apiUrl, signOut, view, orderId }: {
  profile: Profile; stores: Store[]; token: string; apiUrl: string; signOut: () => Promise<void>; view: View; orderId?: string;
}) {
  const [error, setError] = useState("");
  const api: Api = useCallback((route, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return fetch(new URL(route, apiUrl), { ...init, headers, cache: "no-store" });
  }, [apiUrl, token]);
  const administrator = profile.role === "admin";
  const selected = administrator && view === "cashier" ? "dashboard" : view;
  const links = administrator
    ? [{ view: "dashboard", href: "/admin", label: "Indicadores" }, { view: "admin-catalog", href: "/admin/catalogo", label: "Catálogo" }]
    : [{ view: "cashier", href: "/", label: "Atención" }, { view: "kitchen", href: "/preparacion", label: "Preparación" },
      { view: "history", href: "/historial", label: "Historial" }];
  const allowed = links.some((link) => link.view === selected);

  return (
    <main className="min-h-dvh">
      <header className="border-b border-[#dfcfc2] bg-[#fffaf4]">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3 px-5 py-4 md:px-8">
          <div>
            <p className="font-serif text-3xl">CaféCloud</p>
            <p className="text-sm text-[#634c40]">{administrator ? "Administración" : stores[0] && `El Patio del Café - ${storeLocation(stores[0].name)}`}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <span>{fullName(profile)}</span>
            <button className="rounded-lg border border-[#bda899] px-3 py-2 transition-colors hover:border-red-700 hover:bg-red-700 hover:text-white" onClick={() => {
              void signOut().catch(() => setError("No se pudo cerrar la sesión."));
            }}>Cerrar sesión</button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1500px] gap-4 px-5 md:px-8" aria-label="Estación de trabajo">
          {links.map((link) => (
            <Link key={link.view} href={link.href} aria-current={link.view === selected ? "page" : undefined}
              className={`border-b-2 px-1 py-3 font-semibold ${link.view === selected ? "border-[#54352a]" : "border-transparent"}`}>
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
      {error && <p className="mx-auto max-w-[1500px] px-5 pt-4 text-[#9a302d]" role="alert">{error}</p>}
      {!allowed && <p className="mx-auto max-w-[1500px] px-5 py-6 text-[#9a302d]" role="alert">Acceso restringido.</p>}
      {allowed && selected === "cashier" && <Register api={api} employeeId={profile.id} />}
      {allowed && selected === "kitchen" && <Orders api={api} mode="queue" />}
      {allowed && selected === "history" && (orderId
        ? <OrderDetail key={orderId} api={api} orderId={orderId} />
        : <Orders api={api} mode="history" />)}
      {allowed && selected === "dashboard" && <Dashboard api={api} stores={stores} />}
      {allowed && selected === "admin-catalog" && <AdminCatalog api={api} />}
    </main>
  );
}
