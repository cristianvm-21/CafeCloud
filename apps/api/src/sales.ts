import type { createDatabaseClient } from "./supabase.ts";

export const payments = ["efectivo", "tarjeta", "yape", "plin"] as const;
type Payment = typeof payments[number];

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

type Sale = {
  requestId: string;
  customerName: string;
  notes: string;
  paymentMethod: Payment;
  items: { product_id: string; quantity: number }[];
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSale(body: unknown): Sale | null {
  if (!record(body)) return null;
  const { requestId, customerName, notes, paymentMethod, items: lines } = body;
  if (!isUuid(requestId) || typeof customerName !== "string"
    || typeof notes !== "string" || [...notes.trim()].length > 500
    || !payments.some((method) => method === paymentMethod)
    || !Array.isArray(lines) || lines.length < 1 || lines.length > 25) return null;

  const customer = customerName.trim();
  if (!customer || [...customer].length > 100) return null;
  const items: Sale["items"] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (!record(line)) return null;
    const { productId, quantity } = line;
    if (!isUuid(productId) || typeof quantity !== "number" || !Number.isInteger(quantity)
      || quantity < 1 || quantity > 99) return null;
    const id = productId.toLowerCase();
    if (seen.has(id)) return null;
    seen.add(id);
    items.push({ product_id: id, quantity });
  }
  return { requestId, customerName: customer, notes: notes.trim(), paymentMethod: paymentMethod as Payment, items };
}

export type Order = {
  id: string;
  store_id: string;
  store: { name: string };
  employee_id: string;
  employee: { name: string; last_name: string };
  customer_name: string;
  notes: string;
  total: number;
  payment_method: Payment;
  status: "pending" | "preparing" | "ready";
  created_at: string;
  updated_at: string;
  items: {
    product_id: string;
    product_name: string;
    presentation: string;
    quantity: number;
    unit_price_cents: number;
  }[];
};

export const orderFields = `id, store_id, employee_id, customer_name, notes,
  total, payment_method, status, created_at, updated_at,
  store:stores!orders_store_id_fkey(name),
  employee:profiles!orders_employee_id_fkey(name, last_name),
  items:order_items(product_id, product_name, presentation, quantity, unit_price_cents)`;

export async function findOrder(db: ReturnType<typeof createDatabaseClient>, id: unknown, storeId: string | null) {
  if (!isUuid(id)) return null;
  const query = db.from("orders").select(orderFields).eq("id", id).order("product_name", { referencedTable: "items" });
  if (storeId) query.eq("store_id", storeId);
  const { data, error } = await query.maybeSingle<Order>();
  if (error) throw error;
  return data;
}
