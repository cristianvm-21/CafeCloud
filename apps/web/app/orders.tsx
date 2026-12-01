"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { moneyInSoles, paymentLabels, statusLabels } from "./register";
import type { Order } from "./register";
import type { Api } from "./workspace";

const timestamp = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Lima",
});
const nextStep = { pending: "preparing", preparing: "ready" } as const;
const action = { pending: "Iniciar preparación", preparing: "Marcar listo" };

export function Orders({ api, mode }: { api: Api; mode: "queue" | "history" }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await api(`/v1/orders?view=${mode}&page=${page}`, { signal: request.signal });
        if (!response.ok) throw new Error();
        const payload = await response.json();
        if (request.signal.aborted) return;
        setOrders(payload.orders);
        setHasMore(payload.hasMore);
      } catch {
        if (!request.signal.aborted) setError("No se pudieron consultar los pedidos.");
      }
      if (!request.signal.aborted) timer = setTimeout(refresh, 5000);
    }
    void refresh();
    return () => { request.abort(); clearTimeout(timer); };
  }, [api, mode, page, revision]);

  async function advance(order: Order) {
    if (order.status === "ready" || busy) return;
    setBusy(order.id);
    setError("");
    try {
      const response = await api(`/v1/orders/${order.id}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStep[order.status] }),
      });
      if (response.status === 409) {
        setError("Otra persona actualizó el pedido. Revisa el estado actual.");
        return;
      }
      if (!response.ok) throw new Error();
      const { order: updated } = await response.json();
      setOrders((previous) => previous?.map((entry) => entry.id === updated.id ? updated : entry) ?? null);
    } catch {
      setError("No se pudo actualizar el estado.");
    } finally {
      setBusy("");
      setRevision((value) => value + 1);
    }
  }

  return (
    <section className="mx-auto max-w-[1500px] px-5 py-6 md:px-8">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h1 className="font-serif text-4xl">{mode === "queue" ? "Preparación" : "Historial de pedidos"}</h1>
        <button className="rounded-lg border border-[#bda899] px-3 py-2" onClick={() => {
          setError(""); setRevision((value) => value + 1);
        }}>Actualizar</button>
      </div>
      {error && <p className="mb-3 text-[#9a302d]" role="alert">{error}</p>}
      {!orders && !error && <p role="status">Cargando pedidos…</p>}
      {orders?.length === 0 && <p>No hay pedidos para mostrar.</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {orders?.map((order) => (
          <article key={order.id} aria-label={`Pedido ${order.id}`}
            className="grid content-start gap-3 rounded-xl border border-[#dfcfc2] bg-[#fffaf4] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="text-xl font-semibold">{order.customer_name}</h2>
              <span className={`rounded px-2 py-1 text-sm font-semibold ${order.status === "ready" ? "bg-green-100 text-green-900" :
                order.status === "preparing" ? "bg-blue-100 text-blue-900" : "bg-amber-100 text-amber-900"}`}>
                {statusLabels[order.status]}
              </span>
            </div>
            <p className="break-all text-sm text-[#634c40]">{order.id}</p>
            <p className="text-sm text-[#634c40]">{timestamp.format(new Date(order.created_at))}</p>
            <ul>{order.items.map((item) => <li key={item.product_id}>{item.quantity} × {item.product_name}</li>)}</ul>
            {order.notes && <p className="rounded bg-[#f6eee4] p-2">Indicaciones: {order.notes}</p>}
            {mode === "queue" && order.status !== "ready" && (
              <button className="rounded-lg bg-[#54352a] px-3 py-2 font-semibold text-white disabled:opacity-60"
                disabled={!!busy} onClick={() => void advance(order)}>{action[order.status]}</button>
            )}
            {mode === "history" && <>
              <p className="font-semibold">{moneyInSoles(order.total)} · {paymentLabels[order.payment_method]}</p>
              <Link className="font-semibold underline" href={`/historial/${order.id}`}>Ver pedido y recibo</Link>
            </>}
          </article>
        ))}
      </div>
      {mode === "history" && (page > 0 || hasMore) && <nav className="mt-5 flex gap-3" aria-label="Páginas">
        <button className="rounded-lg border px-3 py-2 disabled:opacity-50" disabled={page === 0}
          onClick={() => { setOrders(null); setPage(page - 1); }}>Anterior</button>
        <button className="rounded-lg border px-3 py-2 disabled:opacity-50" disabled={!hasMore}
          onClick={() => { setOrders(null); setPage(page + 1); }}>Siguiente</button>
      </nav>}
    </section>
  );
}
