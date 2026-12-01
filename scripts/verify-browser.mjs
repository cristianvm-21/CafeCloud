import assert from "node:assert/strict";
import { demoEmail } from "../apps/api/scripts/demo-email.ts";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const webUrl = process.env.TEST_WEB_URL || "http://localhost:3000";
const password = process.env.DEMO_USER_PASSWORD;
assert.ok(password, "Define DEMO_USER_PASSWORD.");
const full = process.argv.includes("--full");
const resume = process.argv[process.argv.indexOf("--resume") + 1];
const resumeId = process.argv.includes("--resume") ? resume : null;
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || undefined });
const output = new URL("../.local/", import.meta.url);
await mkdir(output, { recursive: true });

async function login(code, url = webUrl) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, acceptDownloads: true });
  page.setDefaultTimeout(15_000);
  await page.goto(url);
  await page.getByLabel("Correo electrónico").fill(demoEmail(code));
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).waitFor();
  return page;
}

try {
  if (resumeId) {
    const page = await login("demo-01-1", new URL(`/?pedido=${encodeURIComponent(resumeId)}`, webUrl).href);
    await page.getByRole("heading", { name: "Detalle del pedido" }).waitFor();
    await page.getByText(resumeId, { exact: true }).waitFor();
    await page.getByRole("heading", { name: "Ana", exact: true }).waitFor();
    await page.getByText("Listo", { exact: true }).waitFor();
    await page.getByText("Indicaciones: una sin azúcar", { exact: true }).waitFor();
    console.info(`Pedido ${resumeId}: sigue Listo y conserva sus indicaciones.`);
  } else {
    await runSale();
  }
} finally {
  await browser.close();
}

async function runSale() {
  const page = await login("demo-01-1");
  if (full) {
    await page.goto(new URL("/admin", webUrl).href);
    await page.getByText("Acceso restringido.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Indicadores de ventas" }).count(), 0);
    await page.getByRole("link", { name: "Atención", exact: true }).click();
  }
  await page.getByRole("heading", { name: "Atención", exact: true }).waitFor();
  const category = page.getByRole("combobox", { name: "Categoría" });
  await category.selectOption({ label: "Cafés calientes" });
  assert.equal(await page.getByRole("region", { name: "Catálogo" }).getByRole("listitem").count(), 7);
  await category.selectOption("");

  const search = page.getByRole("textbox", { name: "Buscar bebida" });
  await search.fill("latte");
  const latte = page.getByRole("img", { name: "Latte", exact: true });
  await latte.waitFor();
  await page.waitForFunction(() => [...document.images].some((entry) => entry.alt === "Latte" && entry.naturalWidth > 0));
  await page.getByRole("button", { name: "Agregar Latte", exact: true }).click();
  await page.getByRole("button", { name: "Añadir una unidad de Latte", exact: true }).click();
  await search.fill("manzanilla");
  await page.getByRole("button", { name: "Agregar Infusión de manzanilla", exact: true }).click();
  await page.getByLabel("Nombre del cliente").fill("Ana");
  await page.getByLabel("Indicaciones").fill("una sin azúcar");
  await page.getByLabel("Método de pago").selectOption("yape");
  const expected = await page.getByRole("complementary", { name: "Pedido" }).getByText(/^S\/ /).innerText();
  const saved = page.waitForResponse((response) => response.request().method() === "POST"
    && new URL(response.url()).pathname === "/v1/orders");
  await page.getByRole("button", { name: "Confirmar cobro" }).click();
  const response = await saved;
  assert.equal(response.status(), 201, await response.text());
  const requestId = await response.headerValue("x-request-id");
  const { order } = await response.json();
  assert.equal(expected, `S/ ${order.total.toFixed(2)}`);
  assert.equal(order.store.name, "Miraflores");
  assert.equal(order.notes, "una sin azúcar");
  assert.deepEqual(order.items.map((item) => item.quantity).sort(), [1, 2]);

  await page.getByRole("heading", { name: "Cobro registrado" }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Cobro registrado" }).waitFor();
  await page.getByText(order.id, { exact: true }).waitFor();
  await page.getByText("Indicaciones: una sin azúcar", { exact: true }).waitFor();
  await page.getByText("2 × Latte", { exact: true }).waitFor();
  await page.getByText("1 × Infusión de manzanilla", { exact: true }).waitFor();
  await page.getByText("Ana · Pendiente", { exact: true }).waitFor();
  await page.getByText(`${expected} · Yape`, { exact: true }).waitFor();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar recibo PDF" }).click();
  const download = await downloading;
  const receipt = new URL("recibo-browser.pdf", output);
  await download.saveAs(fileURLToPath(receipt));
  assert.equal((await readFile(receipt)).subarray(0, 4).toString(), "%PDF");
  console.info(`Tablet: catálogo e imagen cargados. Venta ${order.id}, ${expected} por Yape, recuperada tras recargar. PDF descargado.`);
  if (requestId) console.info(`Solicitud de la venta: ${requestId}.`);
  if (full) {
    const kitchen = await login("demo-01-2", new URL("/preparacion", webUrl).href);
    const card = kitchen.getByRole("article", { name: `Pedido ${order.id}` });
    await card.getByText("Indicaciones: una sin azúcar", { exact: true }).waitFor();
    await card.getByRole("button", { name: "Iniciar preparación" }).click();
    await card.getByText("En preparación", { exact: true }).waitFor();
    await page.getByText("Ana · En preparación", { exact: true }).waitFor();
    await card.getByRole("button", { name: "Marcar listo" }).click();
    await card.getByText("Listo", { exact: true }).waitFor();
    await page.getByText("Ana · Listo", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("Ana · Listo", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Historial", exact: true }).click();
    const historical = page.getByRole("article", { name: `Pedido ${order.id}` });
    await historical.getByText("Listo", { exact: true }).waitFor();
    await historical.getByRole("link", { name: "Ver pedido y recibo" }).click();
    await page.getByRole("heading", { name: "Detalle del pedido" }).waitFor();
    await page.getByRole("heading", { name: "Ana", exact: true }).waitFor();
    await page.getByText("Listo", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Descargar recibo PDF" }).waitFor();

    const admin = await login("demo-admin", new URL("/admin", webUrl).href);
    await admin.getByRole("heading", { name: "Indicadores de ventas" }).waitFor();
    await admin.getByRole("table", { name: "Por método de pago" }).getByRole("row", { name: /^Yape/ }).waitFor();
    await admin.getByRole("link", { name: "Catálogo", exact: true }).click();
    await admin.getByRole("button", { name: "Editar Latte", exact: true }).click();
    await admin.getByLabel("Precio en soles").waitFor();
    console.info(`Flujo completo: ${order.id} pasó a En preparación y Listo, se recuperó desde Historial y se comprobó el panel de administración.`);
  }
}
