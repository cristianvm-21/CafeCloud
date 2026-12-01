import assert from "node:assert/strict";
import { demoEmail } from "./demo-email.ts";
import { createAuthClient, createDatabaseClient } from "../src/supabase.ts";

const password = process.env.DEMO_USER_PASSWORD;
assert.ok(password, "Define DEMO_USER_PASSWORD.");
const base = process.env.API_URL || "http://127.0.0.1:4000";

async function session(code: string) {
  const { data, error } = await createAuthClient().auth.signInWithPassword({
    email: demoEmail(code), password: password!,
  });
  if (error) throw error;
  return (path: string, method = "GET", body?: unknown) => fetch(new URL(path, base), {
    method, headers: { Authorization: `Bearer ${data.session.access_token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function json(response: Response, status = 200) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

type Counts = { revenueCents: number; units: number; orders: number };
type Row = Counts & { id: string };
type Metrics = Counts & { byStore: Row[]; byEmployee: Row[]; byPayment: Row[]; byDate: Row[]; byStatus: Row[] };
const get = (rows: Row[], id: string) => rows.find((row) => row.id === id)
  ?? { revenueCents: 0, units: 0, orders: 0 };
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Lima" }).format(new Date());
const metricPath = `/v1/admin/metrics?from=${day}&to=${day}`;
const [cashier, kitchen, outsider, admin] = await Promise.all(
  ["demo-01-1", "demo-01-2", "demo-02-1", "demo-admin"].map(session),
);
const before: Metrics = (await json(await admin(metricPath))).metrics;
assert.equal((await cashier(metricPath)).status, 403);
console.info(`Antes (${day}): ${before.orders} venta(s), ${before.units} unidades, ${before.revenueCents} céntimos.`);

const { products } = await json(await cashier("/v1/catalog"));
const latte = products.find((product: { slug: string }) => product.slug === "latte");
const tea = products.find((product: { slug: string }) => product.slug === "manzanilla");
assert.ok(latte && tea);
const { order } = await json(await cashier("/v1/orders", "POST", {
  requestId: crypto.randomUUID(), customerName: "Ana", notes: "una sin azúcar", paymentMethod: "yape",
  items: [{ productId: latte.id, quantity: 2 }, { productId: tea.id, quantity: 1 }],
}), 201);
assert.equal(Math.round(order.total * 100), latte.price_cents * 2 + tea.price_cents);

const after: Metrics = (await json(await admin(metricPath))).metrics;
function assertSale(previous: Counts, current: Counts) {
  assert.equal(current.revenueCents - previous.revenueCents, Math.round(order.total * 100));
  assert.equal(current.units - previous.units, 3);
  assert.equal(current.orders - previous.orders, 1);
}
assertSale(before, after);
assertSale(get(before.byStore, order.store_id), get(after.byStore, order.store_id));
assertSale(get(before.byEmployee, order.employee_id), get(after.byEmployee, order.employee_id));
assertSale(get(before.byPayment, "yape"), get(after.byPayment, "yape"));
assertSale(get(before.byDate, day), get(after.byDate, day));
assert.equal(after.byPayment.reduce((sum, row) => sum + row.revenueCents, 0), after.revenueCents);
console.info(`Después: ${after.orders} venta(s), ${after.units} unidades, ${after.revenueCents} céntimos. Conciliación por sede, empleado, Yape y fecha correcta.`);

const detail = `/v1/orders/${order.id}`;
const status = `${detail}/status`;
const { orders: queue } = await json(await kitchen("/v1/orders?view=queue"));
assert.equal(queue.find((entry: { id: string }) => entry.id === order.id)?.notes, "una sin azúcar");
assert.equal((await outsider(detail)).status, 404);
assert.equal((await outsider(status, "PATCH", { status: "preparing" })).status, 404);
assert.equal((await kitchen(status, "PATCH", { status: "ready" })).status, 409);
for (const stage of ["preparing", "ready"]) {
  assert.equal((await json(await kitchen(status, "PATCH", { status: stage }))).order.status, stage);
  assert.equal((await json(await cashier(detail))).order.status, stage);
}
const ready: Metrics = (await json(await admin(metricPath))).metrics;
assert.deepEqual({ ...ready, byStatus: after.byStatus }, after);
assert.equal(get(ready.byStatus, "ready").orders, get(after.byStatus, "ready").orders + 1);
assert.equal(get(ready.byStatus, "pending").orders, get(after.byStatus, "pending").orders - 1);

const edit = `/v1/admin/products/${latte.id}`;
assert.equal((await cashier(edit, "PATCH", { priceCents: latte.price_cents + 100 })).status, 403);
let uploadedImage = "";
const originalImage = new URL(latte.image_url).pathname.split("/catalog-images/")[1];
try {
  await json(await admin(edit, "PATCH", { priceCents: latte.price_cents + 100 }));
  for (const employee of [cashier, outsider]) {
    const { products: catalog } = await json(await employee("/v1/catalog"));
    assert.equal(catalog.find((product: { id: string }) => product.id === latte.id).price_cents, latte.price_cents + 100);
  }
  await json(await admin(edit, "PATCH", { enabled: false }));
  for (const employee of [cashier, outsider]) {
    const { products: catalog } = await json(await employee("/v1/catalog"));
    assert.ok(!catalog.some((product: { id: string }) => product.id === latte.id));
  }
  const historical = (await json(await cashier(detail))).order;
  assert.equal(historical.total, order.total);
  assert.equal(historical.items.find((item: { product_id: string }) => item.product_id === latte.id).unit_price_cents,
    latte.price_cents);
  if (process.env.TEST_ADMIN_MEDIA === "1") {
    const { data, error } = await createAuthClient().auth.signInWithPassword({
      email: demoEmail("demo-admin"), password,
    });
    if (error) throw error;
    const download = await fetch(latte.image_url);
    assert.equal(download.status, 200);
    const image = await download.arrayBuffer();
    const upload = await fetch(new URL("/v1/admin/images", base), {
      method: "POST",
      headers: { "Content-Type": "image/webp", Authorization: `Bearer ${data.session.access_token}` },
      body: image,
    });
    uploadedImage = (await json(upload, 201)).path;
    await json(await admin(edit, "PATCH", { imagePath: uploadedImage, enabled: true }));
    const updated = (await json(await cashier("/v1/catalog"))).products.find((p: { id: string }) => p.id === latte.id);
    assert.ok(new URL(updated.image_url).pathname.endsWith(uploadedImage));
    const publicImage = await fetch(updated.image_url);
    assert.equal(publicImage.status, 200);
    assert.deepEqual(Buffer.from(await publicImage.arrayBuffer()), Buffer.from(image));
    console.info("Una imagen de catálogo cargada por administración se sirvió desde Storage.");
  }
} finally {
  await json(await admin(edit, "PATCH", {
    priceCents: latte.price_cents, enabled: true, ...(uploadedImage ? { imagePath: originalImage } : {}),
  }));
  if (uploadedImage) {
    const { error } = await createDatabaseClient().storage.from("catalog-images").remove([uploadedImage]);
    if (error) {
      console.error("No se pudo retirar la imagen de prueba.", error.message);
      process.exitCode = 1;
    }
  }
}

console.info(`Pedido ${order.id}: Listo, ingresos sin cambios, aislamiento por sede y administración verificados.`);
