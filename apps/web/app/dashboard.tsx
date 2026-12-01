"use client";

import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { money, paymentLabels, statusLabels } from "./register";
import type { Api, Store } from "./workspace";
import { fullName, fullStoreName, storeLocation } from "./names";

type Row = { id: string; label: string; revenueCents: number; units: number; orders: number };
type Metrics = { revenueCents: number; units: number; orders: number; byStore: Row[]; byEmployee: Row[];
  byPayment: Row[]; byDate: Row[]; byStatus: Row[] };
type Employee = { id: string; name: string; last_name?: string; store_id: string | null };
type Report = { metrics: Metrics; employees?: Employee[] };
const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Lima" });
const displayDate = new Intl.DateTimeFormat("es-PE", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (day: string) => displayDate.format(new Date(day + "T00:00:00Z"));
const counts = new Intl.NumberFormat("es-PE");
function storeOption(store: Store) {
  const number = /^(?:sede|demo)-(\d+)$/.exec(store.code)?.[1];
  if (!number) return fullStoreName(store.name);
  return `Sede ${number} · ${storeLocation(store.name)}`;
}

function employeesFromSales(rows: Row[], stores: Store[]): Employee[] {
  const storesByCode = new Map(stores.map((store) => [store.code, store.id]));
  return rows.map(({ id, label }) => {
    const number = /\s·\sSede (\d{2})$/.exec(label)?.[1];
    return { id, name: label, store_id: number ? storesByCode.get(`sede-${number}`) ?? storesByCode.get(`demo-${number}`) ?? null : null };
  });
}

function initialPeriod() {
  const to = date.format(new Date());
  const [year, month] = to.split("-").map(Number);
  return { from: new Date(Date.UTC(year, month - 4, 1)).toISOString().slice(0, 10), to };
}

export function Dashboard({ api, stores }: { api: Api; stores: Store[] }) {
  const [period, setPeriod] = useState(initialPeriod);
  const [report, setReport] = useState<Report | null>(null);
  const [storeId, setStoreId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const request = new AbortController();
    const query = new URLSearchParams(period);
    api(`/v1/admin/metrics?${query}`, { signal: request.signal }).then(async (response) => {
      if (response.status === 400) throw new Error("Elige un período válido de hasta un año.");
      if (!response.ok) throw new Error("No se pudieron consultar los indicadores.");
      const result: Report = await response.json();
      if (!request.signal.aborted) setReport(result);
    }).catch((failure: Error) => {
      if (!request.signal.aborted) setError(failure.name === "TypeError"
        ? "No se pudo conectar a CaféCloud." : failure.message);
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [api, period]);

  function changePeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setLoading(true);
    setError("");
    setReport(null);
    setPeriod({ from: String(form.get("from")), to: String(form.get("to")) });
  }

  const metrics = report?.metrics;
  const employees = report?.employees ?? employeesFromSales(metrics?.byEmployee ?? [], stores);
  const employeeMetrics = new Map(metrics?.byEmployee.map((row) => [row.id, row]));
  const employeeRows = employees.filter((employee) => !storeId || employee.store_id === storeId)
    .map((employee) => ({
      revenueCents: 0, units: 0, orders: 0, ...employeeMetrics.get(employee.id),
      id: employee.id, label: fullName(employee),
    }));
  const dates = new Map(metrics?.byDate.map((row) => [row.id, row.revenueCents]));
  const start = Date.parse(period.from);
  const duration = (Date.parse(period.to) - start) / 86400000;
  const timeline = metrics?.byDate.length && duration >= 0 && duration <= 366 ? Array.from({ length: duration + 1 }, (_, index) => {
    const id = new Date(start + index * 86400000).toISOString().slice(0, 10);
    return { id, revenueCents: dates.get(id) ?? 0 };
  }) : [];
  const max = Math.max(1, ...timeline.map((row) => row.revenueCents));
  return (
    <section className="mx-auto grid max-w-[1500px] gap-5 px-5 py-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-4xl">Indicadores de ventas</h1>
        <form className="flex flex-wrap items-end gap-2" onSubmit={changePeriod}>
          <label className="grid gap-1 text-sm">Desde<input className="rounded-lg border bg-white p-2" name="from" type="date" defaultValue={period.from} required /></label>
          <label className="grid gap-1 text-sm">Hasta<input className="rounded-lg border bg-white p-2" name="to" type="date" defaultValue={period.to} required /></label>
          <button className="rounded-lg bg-[#54352a] px-3 py-2 font-semibold text-white">Consultar</button>
        </form>
      </div>
      {error && <p className="text-[#9a302d]" role="alert">{error}</p>}
      {loading && <p role="status">Consultando indicadores…</p>}
      {metrics && !loading && !error && (
        <>
          <dl className="grid gap-3 sm:grid-cols-3">
            {[["Ventas totales", money(metrics.revenueCents)], ["Unidades vendidas", counts.format(metrics.units)],
              ["Pedidos cobrados", counts.format(metrics.orders)]].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-[#dfcfc2] bg-[#fffaf4] p-5">
                <dt className="font-semibold text-[#634c40]">{label}</dt>
                <dd className="mt-2 font-serif text-3xl">{value}</dd>
              </div>
            ))}
          </dl>
          <section className="rounded-xl border border-[#dfcfc2] bg-[#fffaf4] p-5">
            <h2 className="mb-4 font-serif text-2xl">Evolución de ventas</h2>
            {metrics.byDate.length > 0 ? <>
              <div className="flex h-36 items-end gap-px border-b border-[#dfcfc2]" aria-hidden="true">
                {timeline.map((row) => <div className="min-w-0 flex-1 rounded-t bg-[#9b5e47]" key={row.id}
                  style={{ height: `${row.revenueCents / max * 100}%` }} title={`${dayLabel(row.id)} · ${money(row.revenueCents)}`} />)}
              </div>
              <div className="my-2 flex justify-between text-sm text-[#634c40]">
                <span>{dayLabel(period.from)}</span><span>{dayLabel(period.to)}</span>
              </div>
              <details><summary className="cursor-pointer font-semibold">Ventas por fecha</summary>
                <Breakdown title="Ventas por fecha" rows={metrics.byDate} label={(row) => dayLabel(row.id)} />
              </details>
            </> : <p>No hay ventas en este período.</p>}
          </section>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Breakdown title="Por establecimiento" rows={metrics.byStore} label={(row) => fullStoreName(row.label)} />
            <Breakdown title="Por empleado" rows={employeeRows} scrollKey={storeId}
              emptyText={report?.employees ? "No hay empleados para esta selección." : "No hay empleados con ventas para esta selección."}
              filter={<label className="flex flex-wrap items-center gap-2 text-sm">
                Sede
                <select className="max-w-full rounded-lg border border-[#dfcfc2] bg-white px-2 py-1.5" value={storeId}
                  onChange={(event) => setStoreId(event.target.value)}>
                  <option value="">Todas las sedes</option>
                  {stores.map((store) => <option key={store.id} value={store.id}>{storeOption(store)}</option>)}
                </select>
              </label>}
            />
            <Breakdown title="Por método de pago" rows={metrics.byPayment} label={(row) => paymentLabels[row.id]} />
            <Breakdown title="Por estado de preparación" rows={metrics.byStatus}
              label={(row) => statusLabels[row.id as keyof typeof statusLabels]} />
          </div>
        </>
      )}
    </section>
  );
}

function Breakdown({ title, rows, label = (row) => row.label, filter, scrollKey, emptyText = "Sin ventas." }: {
  title: string; rows: Row[]; label?: (row: Row) => string; filter?: ReactNode; scrollKey?: string; emptyText?: string;
}) {
  const scrollable = scrollKey !== undefined;
  return <section className="min-w-0 rounded-xl border border-[#dfcfc2] bg-[#fffaf4] p-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-serif text-2xl">{title}</h2>
      {filter}
    </div>
    {rows.length === 0 ? <p>{emptyText}</p> : (
      <div key={scrollKey} className={scrollable ? "max-h-96 overflow-auto" : "overflow-x-auto"}
        role={scrollable ? "region" : undefined} aria-label={scrollable ? "Resultados por empleado" : undefined}
        tabIndex={scrollable ? 0 : undefined}>
        <table className={`w-full text-left text-sm ${scrollable ? "border-separate border-spacing-0" : ""}`} aria-label={title}>
          <thead className={scrollable ? "sticky top-0 bg-[#fffaf4] [&_th]:border-b [&_th]:border-[#dfcfc2]" : undefined}>
            <tr className="text-[#634c40]">
              <th scope="col">Detalle</th>
              <th scope="col" className="text-right">Ventas</th>
              <th scope="col" className="text-right">Unidades</th>
              <th scope="col" className="text-right">Pedidos</th>
            </tr>
          </thead>
          <tbody>{rows.map((row) => (
            <tr className={scrollable ? "[&>*]:border-b [&>*]:border-[#dfcfc2]" : "border-t border-[#dfcfc2]"} key={row.id}>
              <th scope="row" className="py-2 pr-2 font-medium">{label(row)}</th>
              <td className="whitespace-nowrap px-2 text-right">{money(row.revenueCents)}</td>
              <td className="px-2 text-right">{counts.format(row.units)}</td>
              <td className="text-right">{counts.format(row.orders)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    )}
  </section>;
}
