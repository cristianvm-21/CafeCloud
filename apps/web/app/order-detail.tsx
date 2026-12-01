"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { downloadReceipt } from "./download-receipt";
import { money, moneyInSoles, paymentLabels, statusLabels } from "./register";
import { fullName, fullStoreName } from "./names";
import type { Order } from "./register";
import type { Api } from "./workspace";

type Detail = Omit<Order, "items"> & {
  employee: { name: string; last_name: string };
  items: (Order["items"][number] & { presentation: string; image_url?: string | null })[];
};

const date = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "long", timeStyle: "short", timeZone: "America/Lima",
});
const card = "rounded-2xl border border-[#dfcfc2] bg-[#fffaf4] p-5 sm:p-6";

export function OrderDetail({ api, orderId }: { api: Api; orderId: string }) {
  const [order, setOrder] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    async function load() {
      try {
        const response = await api(`/v1/orders/${encodeURIComponent(orderId)}?images=1`, { signal: request.signal });
        if (response.status === 404) {
          if (!request.signal.aborted) setError("Este pedido no está disponible en tu sede.");
          return;
        }
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!request.signal.aborted) setOrder(result.order);
      } catch {
        if (!request.signal.aborted) setError("No se pudo cargar el detalle del pedido.");
      }
    }
    void load();
    return () => request.abort();
  }, [api, orderId]);

  async function download() {
    setDownloading(true);
    setDownloadError("");
    try {
      await downloadReceipt(api, orderId);
    } catch {
      setDownloadError("No se pudo descargar el recibo.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="mx-auto grid max-w-5xl gap-5 px-5 py-7 sm:px-8">
      <div>
        <Link href="/historial" className="text-sm font-semibold text-[#634c40] underline underline-offset-4">Volver al historial</Link>
        <h1 className="mt-3 font-serif text-4xl">Detalle del pedido</h1>
      </div>
      {error ? <p role="alert" className={card}>{error}</p> : !order ? (
        <p role="status" className={card}>Cargando pedido…</p>
      ) : (
        <>
          <section className={card} aria-label="Datos del pedido">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-2xl">{order.customer_name}</h2>
              <span className="rounded-full bg-[#efe4d8] px-3 py-1 text-sm font-semibold">{statusLabels[order.status]}</span>
            </div>
            <p className="mt-2 break-all text-sm text-[#634c40]">{order.id}</p>
            <dl className="mt-4 grid gap-3 sm:grid-cols-3">
              <div><dt className="text-sm text-[#634c40]">Establecimiento</dt><dd>{fullStoreName(order.store.name)}</dd></div>
              <div><dt className="text-sm text-[#634c40]">Fecha</dt><dd>{date.format(new Date(order.created_at))}</dd></div>
              <div><dt className="text-sm text-[#634c40]">Atendido por</dt><dd>{fullName(order.employee)}</dd></div>
            </dl>
            {order.notes && <p className="mt-4 border-t border-[#dfcfc2] pt-3">Indicaciones: {order.notes}</p>}
          </section>
          <div className="grid items-stretch gap-5 md:grid-cols-[minmax(0,1fr)_17rem]">
            <section className={card}>
              <h2 className="font-serif text-2xl">Productos</h2>
              <ul className="mt-2 divide-y divide-[#dfcfc2]">
                {order.items.map((item) => (
                  <li key={item.product_id} className="flex items-center gap-3 py-3">
                    <ProductPhoto key={item.image_url} src={item.image_url} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{item.product_name}</p>
                      <p className="text-sm text-[#634c40]">{item.presentation} · {item.quantity} × {money(item.unit_price_cents)}</p>
                    </div>
                    <p className="whitespace-nowrap font-semibold">{money(item.quantity * item.unit_price_cents)}</p>
                  </li>
                ))}
              </ul>
            </section>
            <section className={card}>
              <h2 className="font-serif text-2xl">Detalle del pago</h2>
              <dl className="mt-4 space-y-4">
                <div><dt className="text-sm text-[#634c40]">Método de pago</dt>
                  <dd className="mt-1 inline-block rounded-full bg-[#efe4d8] px-3 py-1 font-semibold">{paymentLabels[order.payment_method] ?? order.payment_method}</dd></div>
                <div className="border-t border-[#dfcfc2] pt-3"><dt className="text-sm text-[#634c40]">Total pagado</dt>
                  <dd className="font-serif text-3xl">{moneyInSoles(order.total)}</dd></div>
              </dl>
              <button type="button" onClick={() => void download()} disabled={downloading}
                className="mt-5 w-full rounded-lg bg-[#54352a] px-4 py-3 font-semibold text-white disabled:opacity-60">
                {downloading ? "Descargando…" : "Descargar recibo PDF"}
              </button>
              {downloadError && <p role="alert" className="mt-2 text-sm text-[#9a302d]">{downloadError}</p>}
            </section>
          </div>
        </>
      )}
    </section>
  );
}

function ProductPhoto({ src }: { src?: string | null }) {
  const [failed, setFailed] = useState(false);
  return src && !failed
    ? <Image src={src} alt="" unoptimized width={64} height={64} onError={() => setFailed(true)}
      className="size-16 shrink-0 rounded-lg object-cover" />
    : <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-[#efe4d8] text-center text-xs text-[#634c40]">Sin imagen</span>;
}
