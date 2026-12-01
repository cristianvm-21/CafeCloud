import assert from "node:assert/strict";
import { demoEmail } from "./demo-email.ts";
import { createAuthClient, createDatabaseClient } from "../src/supabase.ts";

const db = createDatabaseClient();
const password = process.env.DEMO_USER_PASSWORD;
assert.ok(password, "Define DEMO_USER_PASSWORD.");
const baseUrl = process.env.API_URL || "http://127.0.0.1:4000";

async function tokenFor(code: string) {
  const { data, error } = await createAuthClient().auth.signInWithPassword({
    email: demoEmail(code), password: password!,
  });
  if (error) throw error;
  return data.session.access_token;
}

const employee = await tokenFor("demo-01-1");
const otherStore = await tokenFor("demo-02-1");
function api(path: string, token = employee, init?: RequestInit) {
  return fetch(new URL(path, baseUrl), {
    ...init, headers: { Authorization: `Bearer ${token}`, ...init?.headers },
  });
}

const { data: products, error: productsError } = await db.from("products")
  .select("id, slug, price_cents, enabled").in("slug", ["latte", "manzanilla"]);
if (productsError) throw productsError;
const latte = products.find((product) => product.slug === "latte");
const tea = products.find((product) => product.slug === "manzanilla");
assert.ok(latte && tea, "Se requieren Latte e Infusión de manzanilla.");

const firstCatalog = await api("/v1/catalog");
const secondCatalog = await api("/v1/catalog", otherStore);
assert.equal(firstCatalog.status, 200);
assert.equal(secondCatalog.status, 200);
const { products: catalog } = await firstCatalog.json();
assert.equal(catalog.length, 25);
assert.deepEqual((await secondCatalog.json()).products, catalog);
assert.equal(new Set(catalog.map((product: { category: { slug: string } }) => product.category.slug)).size, 4);
for (const product of catalog) {
  assert.ok(new URL(product.image_url).pathname.endsWith(`/demo/${product.slug}.webp`));
}
console.info("25 bebidas en cuatro categorías y con los mismos precios en ambas sedes.");

const sale = {
  requestId: crypto.randomUUID(), customerName: "Ana", notes: "una sin azúcar", paymentMethod: "yape",
  items: [{ productId: latte.id, quantity: 2 }, { productId: tea.id, quantity: 1 }],
};
const placedIds: string[] = [];
const putProduct = async (changes: { enabled?: boolean; price_cents?: number }) => {
  const result = await db.from("products").update(changes).eq("id", latte.id);
  if (result.error) throw result.error;
};
const countOrders = async () => {
  const { count, error } = await db.from("orders").select("id", { count: "exact", head: true });
  if (error) throw error;
  return count;
};
const post = (payload: typeof sale) => api("/v1/orders", employee, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
});

try {
  const before = await countOrders();
  const doubleTap = await Promise.all([post(sale), post(sale)]);
  for (const response of doubleTap) {
    assert.ok(response.status === 201 || response.status === 200,
      `La confirmación concurrente debe funcionar: HTTP ${response.status} ${await response.clone().text()}`);
  }
  const [first, second] = await Promise.all(doubleTap.map((response) => response.json()));
  placedIds.push(first.order.id);
  assert.equal(first.order.id, second.order.id);
  assert.equal(await countOrders(), before! + 1);
  assert.equal(first.order.status, "pending");
  assert.equal(first.order.notes, sale.notes);
  assert.equal(first.order.store.name, "Miraflores");
  assert.equal(Math.round(first.order.total * 100), latte.price_cents * 2 + tea.price_cents);
  assert.equal(first.order.items.reduce((sum: number, line: { quantity: number }) => sum + line.quantity, 0), 3);
  assert.equal((await post({ ...sale, notes: "distinta" })).status, 409);
  const location = `/v1/orders/${first.order.id}`;
  const loaded = await api(location);
  assert.equal(loaded.status, 200);
  assert.deepEqual((await loaded.json()).order, first.order);
  assert.equal((await api(location, otherStore)).status, 404);
  assert.equal((await api(`${location}/receipt`, otherStore)).status, 404);
  console.info("Doble confirmación concurrente: una sola venta. Lectura, indicación y ámbito por sede: correctos.");

  for (const method of ["efectivo", "tarjeta", "plin"]) {
    const response = await post({ ...sale, requestId: crypto.randomUUID(), paymentMethod: method });
    assert.equal(response.status, 201);
    const { order } = await response.json();
    placedIds.push(order.id);
    assert.equal(order.payment_method, method);
  }

  const invalidBefore = await countOrders();
  const invalid = (items: typeof sale.items) => post({ ...sale, requestId: crypto.randomUUID(), items });
  assert.equal((await invalid([])).status, 400);
  assert.equal((await invalid([{ productId: latte.id, quantity: 0 }])).status, 400);
  await putProduct({ enabled: false, price_cents: latte.price_cents + 300 });
  assert.equal((await invalid(sale.items)).status, 409);
  assert.equal(await countOrders(), invalidBefore);
  assert.equal((await post(sale)).status, 200);

  const receipt = await api(`${location}/receipt`);
  assert.equal(receipt.status, 200);
  assert.equal(receipt.headers.get("content-type"), "application/pdf");
  const bytes = Buffer.from(await receipt.arrayBuffer());
  assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
  const persisted = await api(location);
  assert.equal((await persisted.json()).order.total, first.order.total);
  const { writeFile, mkdir } = await import("node:fs/promises");
  const output = new URL("../../../.local/", import.meta.url);
  await mkdir(output, { recursive: true });
  await writeFile(new URL("recibo-fase-02.pdf", output), bytes);
  console.info("Cuatro métodos, catálogo deshabilitado, entradas inválidas y recibo con importe histórico: correctos.");
  console.info(`Recibo comprobado para ${first.order.id}: S/ ${first.order.total.toFixed(2)}.`);
} finally {
  await putProduct({ enabled: latte.enabled, price_cents: latte.price_cents });
  if (placedIds.length) {
    const deletion = await db.from("orders").delete().in("id", placedIds);
    if (deletion.error) {
      console.error("No se pudieron retirar los pedidos temporales.", deletion.error.code);
      process.exitCode = 1;
    }
  }
}
