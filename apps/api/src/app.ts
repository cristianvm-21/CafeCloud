import cors from "cors";
import express from "express";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { catalogImageUrl, createAuthClient, createDatabaseClient } from "./supabase.ts";
import { findOrder, isUuid, orderFields, parseSale } from "./sales.ts";
import { receiptPdf } from "./receipt.ts";
import { createAdminRouter } from "./admin.ts";
import { logOrder } from "./order-log.ts";

type Profile = {
  id: string;
  name: string;
  last_name: string;
  role: "employee" | "admin";
  store_id: string | null;
};

const requireProfile: RequestHandler = async (req, res, next) => {
  const token = /^Bearer (\S+)$/i.exec(req.get("authorization") ?? "")?.[1];
  if (!token) {
    res.status(401).json({ error: "unauthenticated" });
    return;
  }

  const { data: { user }, error: authError } = await createAuthClient().auth.getUser(token);
  if (authError && authError.status !== 400 && authError.status !== 401 && authError.status !== 403) {
    throw authError;
  }
  if (!user) {
    res.status(401).json({ error: "unauthenticated" });
    return;
  }

  const db = createDatabaseClient();
  const { data: profile, error } = await db.from("profiles")
    .select("id, name, last_name, role, store_id").eq("id", user.id).maybeSingle<Profile>();
  if (error) throw error;
  if (!profile) {
    res.status(403).json({ error: "profile_required" });
    return;
  }

  res.locals.profile = profile;
  res.locals.db = db;
  next();
};

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: process.env.WEB_ORIGIN || "http://localhost:3000", exposedHeaders: ["X-Request-Id"] }));
  app.get("/health", (_req, res) => {
    res.set("Cache-Control", "no-store").json({ status: "ok", revision: process.env.K_REVISION ?? null });
  });
  app.use("/v1", (_req, res, next) => {
    const requestId = crypto.randomUUID();
    res.locals.requestId = requestId;
    res.set({ "Cache-Control": "no-store", "X-Request-Id": requestId });
    next();
  });
  app.get("/v1/me", requireProfile, (_req, res) => {
    res.json({ profile: res.locals.profile });
  });
  app.get("/v1/stores", requireProfile, async (_req, res) => {
    const profile: Profile = res.locals.profile;
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const stores = db.from("stores").select("id, code, name, address").order("code");
    if (profile.role === "employee") stores.eq("id", profile.store_id!);

    const { data, error } = await stores;
    if (error) throw error;
    res.json({ stores: data });
  });
  app.get("/v1/catalog", requireProfile, async (_req, res) => {
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const { data, error } = await db.from("products")
      .select("id, slug, name, description, presentation, price_cents, image_path, category:categories!inner(id, name, slug)")
      .eq("enabled", true).order("name");
    if (error) throw error;
    res.json({ products: data.map(({ image_path, ...product }) => ({
      ...product, image_url: catalogImageUrl(db, image_path),
    })) });
  });
  app.post("/v1/orders", requireProfile, express.json({ limit: "32kb" }), async (req, res) => {
    const profile: Profile = res.locals.profile;
    if (profile.role !== "employee") {
      res.status(403).json({ error: "employee_required" });
      return;
    }
    const sale = parseSale(req.body);
    if (!sale) {
      res.status(400).json({ error: "invalid_sale" });
      return;
    }

    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const { data, error } = await db.rpc("record_sale", {
      actor_id: profile.id, confirmation_id: sale.requestId, customer: sale.customerName,
      instructions: sale.notes, payment: sale.paymentMethod, items: sale.items,
    }).single<{ order_id: string; created: boolean }>();
    if (error) {
      const status = { "22023": 400, "42501": 403, P0002: 409, "23505": 409 }[error.code];
      if (!status) throw error;
      res.status(status).json({ error: error.message });
      return;
    }
    const order = await findOrder(db, data.order_id, profile.store_id);
    if (!order) throw new Error("Venta registrada sin detalle disponible.");
    logOrder(req, res, order.id, data.created ? "Venta registrada" : "Confirmación recuperada");
    res.status(data.created ? 201 : 200).json({ order });
  });
  app.get("/v1/orders", requireProfile, async (req, res) => {
    const profile: Profile = res.locals.profile;
    if (profile.role !== "employee") { res.status(403).json({ error: "employee_required" }); return; }
    const { view, page = "0" } = req.query;
    if ((view !== "queue" && view !== "history") || typeof page !== "string" || !/^\d{1,4}$/.test(page)) {
      res.status(400).json({ error: "invalid_order_view" });
      return;
    }
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const orders = db.from("orders").select(orderFields).eq("store_id", profile.store_id!)
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    const offset = Number(page) * 50;
    if (view === "history") orders.range(offset, offset + 50);
    else {
      const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Lima" }).format(new Date());
      orders.not("request_id", "is", null).or(`status.neq.ready,created_at.gte.${today}T00:00:00-05:00`).limit(250);
    }
    const { data, error } = await orders;
    if (error) throw error;
    res.json({ orders: view === "history" ? data.slice(0, 50) : data, hasMore: view === "history" && data.length > 50 });
  });
  app.patch("/v1/orders/:id/status", requireProfile, express.json({ limit: "32kb" }), async (req, res) => {
    const profile: Profile = res.locals.profile;
    if (profile.role !== "employee") { res.status(403).json({ error: "employee_required" }); return; }
    const id = req.params.id;
    const status = req.body?.status;
    if (!isUuid(id)) { res.status(404).json({ error: "order_not_found" }); return; }
    if (status !== "preparing" && status !== "ready") { res.status(400).json({ error: "invalid_status" }); return; }
    const previous = status === "preparing" ? "pending" : "preparing";
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const { data, error } = await db.from("orders")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", id).eq("store_id", profile.store_id!).eq("status", previous)
      .select(orderFields).maybeSingle();
    if (error) throw error;
    if (!data) {
      const exists = await findOrder(db, id, profile.store_id);
      res.status(exists ? 409 : 404).json({ error: exists ? "invalid_transition" : "order_not_found" });
      return;
    }
    logOrder(req, res, id, status === "ready" ? "Pedido listo" : "Pedido en preparación");
    res.json({ order: data });
  });
  app.get("/v1/orders/:id", requireProfile, async (req, res) => {
    const profile: Profile = res.locals.profile;
    const order = await findOrder(res.locals.db, req.params.id, profile.store_id);
    if (!order) {
      res.status(404).json({ error: "order_not_found" });
      return;
    }
    if (req.query.images === "1" && order.items.length) {
      const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
      const { data, error } = await db.from("products").select("id, image_path")
        .in("id", order.items.map((item) => item.product_id));
      if (error) throw error;
      const images = new Map(data.filter((product) => product.image_path)
        .map((product) => [product.id, catalogImageUrl(db, product.image_path)]));
      res.json({ order: { ...order, items: order.items.map((item) => ({
        ...item, image_url: images.get(item.product_id) ?? null,
      })) } });
      return;
    }
    res.json({ order });
  });
  app.get("/v1/orders/:id/receipt", requireProfile, async (req, res) => {
    const profile: Profile = res.locals.profile;
    const order = await findOrder(res.locals.db, req.params.id, profile.store_id);
    if (!order) {
      res.status(404).json({ error: "order_not_found" });
      return;
    }
    res.type("application/pdf").attachment(`recibo-${order.id}.pdf`).send(Buffer.from(await receiptPdf(order)));
  });
  app.use("/v1/admin", createAdminRouter(requireProfile));
  const handleError: ErrorRequestHandler = (error, req, res, _next) => {
    if (error?.type === "entity.parse.failed" || error?.type === "entity.too.large") {
      res.status(error.status).json({ error: "invalid_body" });
      return;
    }
    console.error(JSON.stringify({ severity: "ERROR", message: "Servicio no disponible",
      requestId: res.locals.requestId, method: req.method, route: req.route?.path }));
    res.status(503).json({ error: "service_unavailable" });
  };
  app.use(handleError);
  return app;
}
