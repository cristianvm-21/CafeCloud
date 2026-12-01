"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { money } from "./register";
import type { Api } from "./workspace";

type Category = { id: string; name: string };
type Product = { id: string; name: string; description: string; presentation: string; price_cents: number;
  enabled: boolean; category_id: string; image_url: string | null };
type Catalog = { categories: Category[]; products: Product[] };
const field = "w-full rounded-lg border border-[#bda899] bg-white p-2";
const button = "rounded-lg bg-[#54352a] px-3 py-2 font-semibold text-white disabled:opacity-50";

export function AdminCatalog({ api }: { api: Api }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const edited = catalog?.products.find((product) => product.id === selected);
  useEffect(() => {
    const request = new AbortController();
    api("/v1/admin/catalog", { signal: request.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!request.signal.aborted) setCatalog(result);
    }).catch(() => {
      if (!request.signal.aborted) setError("No se pudo consultar el catálogo.");
    });
    return () => request.abort();
  }, [api, revision]);

  async function save(event: FormEvent<HTMLFormElement>, kind: "category" | "product") {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved("");
    const form = new FormData(event.currentTarget);
    try {
      const name = String(form.get("name"));
      const id = kind === "category" ? categoryId : edited?.id;
      const resource = kind === "category" ? "categories" : "products";
      let body: Record<string, unknown> = { name };
      if (kind === "product") {
        const price = String(form.get("price")).trim().replace(",", ".");
        if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(price)) throw new Error("Ingresa un precio válido en soles.");
        body = { name, description: form.get("description"), presentation: form.get("presentation"),
          priceCents: Math.round(Number(price) * 100), categoryId: form.get("category"),
          enabled: form.get("enabled") === "on" };
        const image = form.get("image");
        if (image instanceof File && image.size > 0) {
          if (image.size > 2097152 || !image.name.toLowerCase().endsWith(".webp")) {
            throw new Error("La imagen debe ser WebP y pesar hasta 2 MB.");
          }
          const upload = await api("/v1/admin/images", {
            method: "POST", headers: { "Content-Type": "image/webp" }, body: image,
          });
          if (!upload.ok) throw new Error("No se pudo cargar la imagen WebP.");
          body.imagePath = (await upload.json()).path;
        }
      }
      const request = await api(`/v1/admin/${resource}${id ? "/" + id : ""}`, {
        method: id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (request.status === 409) throw new Error("Ese nombre o imagen ya está en uso.");
      if (!request.ok) throw new Error("No se pudo guardar. Comprueba los datos ingresados.");
      setSaved(kind === "category" ? "Categoría guardada." : "Bebida guardada.");
      if (kind === "category") setCategoryId("");
      else setSelected(null);
      setRevision((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error && failure.name !== "TypeError" ? failure.message : "No se pudo conectar a CaféCloud.");
    } finally {
      setBusy(false);
    }
  }
  return <section className="mx-auto grid max-w-[1500px] gap-5 px-5 py-6 md:px-8">
    <h1 className="font-serif text-4xl">Administrar catálogo</h1>
    {error && <p className="text-[#9a302d]" role="alert">{error}</p>}
    {saved && <p role="status" className="text-green-900">{saved}</p>}
    {catalog && <>
      <form className="grid items-end gap-3 rounded-xl border border-[#dfcfc2] bg-[#fffaf4] p-4 md:grid-cols-[1fr_1fr_auto]"
        onSubmit={(event) => void save(event, "category")} key={`category-${categoryId}-${revision}`}>
        <label className="grid gap-1">Categoría<select className={field} value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
          <option value="">Nueva categoría</option>
          {catalog.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select></label>
        <label className="grid gap-1">Nombre de categoría<input className={field} name="name" maxLength={100}
          defaultValue={catalog.categories.find((category) => category.id === categoryId)?.name} required /></label>
        <button className={button} disabled={busy}>Guardar categoría</button>
      </form>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Bebidas" className="rounded-xl border border-[#dfcfc2] bg-[#fffaf4] p-4">
          <div className="mb-3 flex justify-between gap-2">
            <h2 className="font-serif text-2xl">Bebidas</h2>
            <button className={button} disabled={busy} onClick={() => setSelected("new")}>Nueva bebida</button>
          </div>
          <ul className="divide-y divide-[#dfcfc2]">{catalog.products.map((product) => (
            <li key={product.id} className="flex items-center gap-3 py-2">
              {product.image_url && <Image unoptimized src={product.image_url} alt="" width={48} height={48} className="size-12 rounded object-cover" />}
              <div className="flex-1"><strong>{product.name}</strong>
                <p className="text-sm text-[#634c40]">{money(product.price_cents)} · {product.enabled ? "Habilitada" : "Deshabilitada"}</p></div>
              <button className="rounded-lg border border-[#bda899] px-3 py-2" disabled={busy}
                onClick={() => setSelected(product.id)} aria-label={`Editar ${product.name}`}>Editar</button>
            </li>
          ))}</ul>
        </section>
        {selected && <form className="grid h-fit gap-3 rounded-xl border border-[#dfcfc2] bg-[#fffaf4] p-4"
          onSubmit={(event) => void save(event, "product")} key={selected}>
          <h2 className="font-serif text-2xl">{edited ? "Editar bebida" : "Nueva bebida"}</h2>
          <label className="grid gap-1">Nombre<input className={field} name="name" maxLength={100} defaultValue={edited?.name} required /></label>
          <label className="grid gap-1">Descripción<textarea className={field} name="description" maxLength={300} defaultValue={edited?.description} required /></label>
          <label className="grid gap-1">Presentación<input className={field} name="presentation" maxLength={40} defaultValue={edited?.presentation} required /></label>
          <label className="grid gap-1">Precio en soles<input className={field} name="price" inputMode="decimal"
            defaultValue={edited ? (edited.price_cents / 100).toFixed(2) : ""} required /></label>
          <label className="grid gap-1">Categoría de bebida<select className={field} name="category" defaultValue={edited?.category_id} required>
            {catalog.categories.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select></label>
          <label className="grid gap-1">Imagen WebP<input className={field} type="file" name="image" accept="image/webp,.webp" required={!edited?.image_url} /></label>
          <label className="flex items-center gap-2"><input name="enabled" type="checkbox" defaultChecked={edited?.enabled ?? true} />Habilitada para ventas</label>
          <div className="flex gap-2"><button className={button} disabled={busy}>Guardar bebida</button>
            <button className="rounded-lg border border-[#bda899] px-3 py-2" type="button" disabled={busy} onClick={() => setSelected(null)}>Cancelar</button></div>
        </form>}
      </div>
    </>}
  </section>;
}
