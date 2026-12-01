"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Api } from "./workspace";
import { downloadReceipt } from "./download-receipt";
import { fullStoreName } from "./names";

type Product = {
  id: string; name: string; description: string; presentation: string; price_cents: number; image_url: string;
  category: { id: string; name: string };
};
export type Order = {
  id: string; customer_name: string; notes: string; store: { name: string }; total: number;
  payment_method: string; status: "pending" | "preparing" | "ready"; created_at: string;
  items: { product_id: string; product_name: string; quantity: number; unit_price_cents: number }[];
};
type Charge = {
  requestId: string; customerName: string; notes: string; paymentMethod: string;
  items: { productId: string; quantity: number }[];
};

export const paymentLabels: Record<string, string> = {
  efectivo: "Efectivo", tarjeta: "Tarjeta", yape: "Yape", plin: "Plin",
};
export const statusLabels = { pending: "Pendiente", preparing: "En preparación", ready: "Listo" };
export const moneyInSoles = (soles: number) => `S/ ${soles.toFixed(2)}`;
export const money = (cents: number) => moneyInSoles(cents / 100);
const searchText = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const field = "w-full rounded-lg border border-[#bda899] bg-white px-3 py-2.5";
const primary = "rounded-lg bg-[#54352a] px-4 py-3 font-semibold text-white disabled:opacity-60";

export function Register({ api, employeeId }: { api: Api; employeeId: string }) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<Charge | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [orderId, setOrderId] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [error, setError] = useState("");
  const locked = useRef(false);
  const storageKey = `cafecloud.confirmation.${employeeId}`;

  useEffect(() => {
    const request = new AbortController();
    api("/v1/catalog", { signal: request.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!request.signal.aborted) setProducts(result.products);
    }).catch(() => {
      if (!request.signal.aborted) setCatalogError("No se pudo cargar el catálogo. Recarga para volver a intentar.");
    });
    return () => request.abort();
  }, [api]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("cobro");
    if (id) setOrderId(id);
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) setPending(JSON.parse(saved));
    } catch {
      setError("No se pudo recuperar la confirmación anterior.");
    }
    setInitialized(true);
  }, [storageKey]);

  useEffect(() => {
    if (!orderId) return;
    const request = new AbortController();
    let scheduled: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await api(`/v1/orders/${encodeURIComponent(orderId)}`, { signal: request.signal });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!request.signal.aborted) setOrder(result.order);
      } catch {
        if (!request.signal.aborted) setError("No se pudo recuperar ese pedido.");
      }
      if (!request.signal.aborted) scheduled = setTimeout(refresh, 5000);
    }
    void refresh();
    return () => { request.abort(); clearTimeout(scheduled); };
  }, [api, orderId]);

  const categories = [...new Map(products?.map((product) => [product.category.id, product.category])).values()];
  const visible = products?.filter((product) => (!category || product.category.id === category)
    && searchText(product.name).includes(searchText(query.trim()))) ?? [];
  const lines = products?.filter((product) => cart[product.id]) ?? [];
  const total = lines.reduce((sum, product) => sum + product.price_cents * cart[product.id], 0);

  function quantity(id: string, adjustment: number) {
    setCart((previous) => ({ ...previous, [id]: Math.min(99, Math.max(0, (previous[id] || 0) + adjustment)) }));
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current || (!pending && !lines.length)) return;
    const fields = new FormData(event.currentTarget);
    const charge = pending ?? {
      requestId: crypto.randomUUID(),
      customerName: String(fields.get("customer")).trim(),
      notes: String(fields.get("notes")),
      paymentMethod: String(fields.get("payment")),
      items: lines.map((product) => ({ productId: product.id, quantity: cart[product.id] })),
    };
    if (!charge.customerName || !charge.paymentMethod) {
      setError("Ingresa el nombre del cliente y el método de pago.");
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    let sent = false;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(charge));
      setPending(charge);
      sent = true;
      const response = await api("/v1/orders", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(charge),
      });
      if (response.status === 400 || response.status === 403 || response.status === 409) {
        const rejection = await response.json();
        if (rejection.error !== "confirmation_reused") {
          sessionStorage.removeItem(storageKey);
          setPending(null);
        }
        setError(rejection.error === "product_unavailable"
          ? "Una bebida dejó de estar disponible. Retírala o recarga el catálogo."
          : "No se pudo registrar el cobro. Revisa los datos del pedido.");
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json();
      const url = new URL(window.location.href);
      url.searchParams.set("cobro", result.order.id);
      window.history.replaceState(null, "", url);
      sessionStorage.removeItem(storageKey);
      setPending(null);
      setOrderId(result.order.id);
      setOrder(result.order);
      setCart({});
    } catch {
      setError(sent ? "No se recibió confirmación. Reintenta este mismo cobro."
        : "El navegador no pudo guardar la confirmación. Comprueba el almacenamiento de la sesión.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function clearOrder() {
    const url = new URL(window.location.href);
    url.searchParams.delete("cobro");
    window.history.replaceState(null, "", url);
    setOrderId("");
    setOrder(null);
    setError("");
  }

  async function download() {
    if (!order) return;
    setError("");
    try {
      await downloadReceipt(api, order.id);
    } catch {
      setError("No se pudo descargar el recibo.");
    }
  }

  return (
    <div className="mx-auto grid max-w-[1500px] gap-6 px-5 py-6 md:grid-cols-[minmax(0,1fr)_19rem] md:px-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:px-8">
      <section aria-label="Catálogo">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h1 className="font-serif text-4xl">Atención</h1>
          <a className="font-semibold underline md:hidden" href="#pedido">Ver pedido</a>
        </div>
        <div className="mb-4 grid gap-2 sm:grid-cols-2">
          <input className={field} aria-label="Buscar bebida" placeholder="Buscar bebida" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select className={field} aria-label="Categoría" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Todas las categorías</option>
            {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        {catalogError && <p role="alert">{catalogError}</p>}
        {!products && !catalogError && <p role="status">Cargando bebidas…</p>}
        {products && !visible.length && <p>No hay bebidas con esos filtros.</p>}
        <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3">
          {visible.map((product) => (
            <li key={product.id} className="overflow-hidden rounded-xl border border-[#dfcfc2] bg-[#fffaf4]">
              <Image unoptimized src={product.image_url} alt={product.name} width={360} height={252} className="aspect-[10/7] w-full object-cover" />
              <div className="grid gap-1 p-3">
                <h2 className="font-semibold">{product.name}</h2>
                <p className="text-sm text-[#634c40]">{product.presentation} · {product.description}</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold">{money(product.price_cents)}</span>
                  <button disabled={!!pending || !!order || busy} className="rounded-lg border border-[#bda899] px-2 py-1.5 text-sm font-semibold disabled:opacity-60"
                    aria-label={`Agregar ${product.name}`} onClick={() => quantity(product.id, 1)}>Agregar</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <aside id="pedido" className="h-fit rounded-2xl border border-[#dfcfc2] bg-[#fffaf4] p-5 md:sticky md:top-4" aria-label="Pedido">
        <h2 className="mb-4 font-serif text-3xl">{order ? "Cobro registrado" : "Pedido"}</h2>
        {order && (
          <div className="grid gap-3">
            <p><strong>{order.customer_name}</strong> · {statusLabels[order.status]}</p>
            <p className="break-all text-sm text-[#634c40]">{order.id}</p>
            <p>{fullStoreName(order.store.name)}</p>
            <ul>{order.items.map((line) => <li key={line.product_id}>{line.quantity} × {line.product_name}</li>)}</ul>
            {order.notes && <p>Indicaciones: {order.notes}</p>}
            <p className="text-lg font-semibold">{moneyInSoles(order.total)} · {paymentLabels[order.payment_method]}</p>
            <button className={primary} onClick={() => void download()}>Descargar recibo PDF</button>
            <button className="rounded-lg border border-[#bda899] p-2" onClick={clearOrder}>Nuevo pedido</button>
          </div>
        )}
        {!order && orderId && (
          <div className="grid gap-3">
            {!error && <p role="status">Recuperando pedido…</p>}
            <button className="rounded-lg border border-[#bda899] p-2" onClick={clearOrder}>Volver al pedido nuevo</button>
          </div>
        )}
        {!order && !orderId && (
          <form className="grid gap-3" onSubmit={confirm}>
            {!pending && (
              <>
                {!lines.length && <p className="text-[#634c40]">Agrega bebidas al pedido.</p>}
                <ul className="divide-y divide-[#dfcfc2]">
                  {lines.map((product) => (
                    <li key={product.id} className="flex items-center justify-between gap-2 py-2">
                      <span>{product.name}</span>
                      <div className="flex items-center gap-2">
                        <button type="button" className="rounded border border-[#bda899] px-2 py-1"
                          aria-label={`Quitar una unidad de ${product.name}`} onClick={() => quantity(product.id, -1)}>−</button>
                        <span>{cart[product.id]}</span>
                        <button type="button" className="rounded border border-[#bda899] px-2 py-1"
                          aria-label={`Añadir una unidad de ${product.name}`} onClick={() => quantity(product.id, 1)}>+</button>
                      </div>
                    </li>
                  ))}
                </ul>
                <label className="grid gap-1">Nombre del cliente<input className={field} name="customer" maxLength={100} required /></label>
                <label className="grid gap-1">Indicaciones<textarea className={field} name="notes" maxLength={500} rows={2} /></label>
                <label className="grid gap-1">Método de pago
                  <select className={field} name="payment" defaultValue="" required>
                    <option value="" disabled>Seleccionar</option>
                    {Object.entries(paymentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <p className="flex justify-between text-lg font-semibold"><span>Total</span><span>{money(total)}</span></p>
              </>
            )}
            {pending && <p>Confirmación pendiente para <strong>{pending.customerName}</strong> · {paymentLabels[pending.paymentMethod]}</p>}
            <button className={primary} disabled={!initialized || busy || (!pending && !lines.length)}>
              {busy ? "Confirmando…" : pending ? "Reintentar confirmación" : "Confirmar cobro"}
            </button>
          </form>
        )}
        {error && <p className="mt-3 text-[#9a302d]" role="alert">{error}</p>}
      </aside>
    </div>
  );
}
