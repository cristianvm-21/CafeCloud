import { Router, json, raw } from "express";
import type { RequestHandler, Response } from "express";
import { catalogImageUrl } from "./supabase.ts";
import type { createDatabaseClient } from "./supabase.ts";
import { isUuid } from "./sales.ts";

const productFields = "id, slug, name, description, presentation, price_cents, image_path, enabled, category_id";
const imagePathPattern = /^(demo\/[a-z0-9-]+|admin\/[a-f0-9-]+)\.webp$/;
const slug = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && [...value.trim()].length <= max;
const validDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

function invalid(res: Response, error = "invalid_input") {
  res.status(400).json({ error });
}

function writeError(res: Response, error: { code: string }) {
  if (error.code === "23505") res.status(409).json({ error: "duplicate_catalog_value" });
  else if (error.code === "23503" || error.code === "23514") invalid(res);
  else throw error;
}

function productChanges(body: unknown, create: boolean) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const fields = body as Record<string, unknown>;
  const changes: Record<string, string | number | boolean> = {};
  for (const [name, max] of [["name", 100], ["description", 300], ["presentation", 40]] as const) {
    const value = fields[name];
    if (create || value !== undefined) {
      if (!text(value, max)) return null;
      changes[name] = value.trim();
    }
  }
  if (create || fields.priceCents !== undefined) {
    const value = fields.priceCents;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 999999) return null;
    changes.price_cents = value;
  }
  if (create || fields.categoryId !== undefined) {
    if (!isUuid(fields.categoryId)) return null;
    changes.category_id = fields.categoryId;
  }
  if (create || fields.imagePath !== undefined) {
    if (typeof fields.imagePath !== "string" || !imagePathPattern.test(fields.imagePath)) return null;
    changes.image_path = fields.imagePath;
  }
  if (create || fields.enabled !== undefined) {
    if (typeof fields.enabled !== "boolean") return null;
    changes.enabled = fields.enabled;
  }
  if (create) {
    const productSlug = slug(String(changes.name));
    if (!productSlug) return null;
    changes.slug = productSlug;
  }
  return Object.keys(changes).length ? changes : null;
}

export function createAdminRouter(requireProfile: RequestHandler) {
  const router = Router();
  router.use(requireProfile, (_req, res, next) => {
    if (res.locals.profile.role !== "admin") {
      res.status(403).json({ error: "admin_required" });
      return;
    }
    next();
  });

  router.get("/metrics", async (req, res) => {
    const { from, to } = req.query;
    if (!validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000) {
      invalid(res, "invalid_period");
      return;
    }
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const [metrics, employees] = await Promise.all([
      db.rpc("sales_metrics", { first_day: from, last_day: to }),
      db.from("profiles").select("id, name, last_name, store_id").eq("role", "employee").order("name").order("id"),
    ]);
    if (metrics.error) throw metrics.error;
    if (employees.error) throw employees.error;
    res.json({ metrics: metrics.data, employees: employees.data });
  });

  router.get("/catalog", async (_req, res) => {
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const [categories, products] = await Promise.all([
      db.from("categories").select("id, slug, name").order("name"),
      db.from("products").select(productFields).order("name"),
    ]);
    if (categories.error || products.error) throw categories.error || products.error;
    res.json({ categories: categories.data, products: products.data!.map((product) => ({
      ...product, image_url: product.image_path ? catalogImageUrl(db, product.image_path) : null,
    })) });
  });

  router.post("/images", raw({ type: "image/webp", limit: "2mb" }), async (req, res) => {
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length < 20 || bytes.subarray(0, 4).toString() !== "RIFF"
      || bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.subarray(8, 12).toString() !== "WEBP"
      || !["VP8 ", "VP8L", "VP8X"].includes(bytes.subarray(12, 16).toString())) {
      invalid(res, "invalid_webp");
      return;
    }
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const path = `admin/${crypto.randomUUID()}.webp`;
    const { error } = await db.storage.from("catalog-images").upload(path, bytes, { contentType: "image/webp" });
    if (error) throw error;
    res.status(201).json({ path });
  });

  router.post("/categories", json({ limit: "32kb" }), async (req, res) => {
    const name = req.body?.name;
    if (!text(name, 100) || !slug(name)) { invalid(res); return; }
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const { data, error } = await db.from("categories").insert({ name: name.trim(), slug: slug(name) })
      .select("id, name, slug").single();
    if (error) { writeError(res, error); return; }
    res.status(201).json({ category: data });
  });

  router.patch("/categories/:id", json({ limit: "32kb" }), async (req, res) => {
    const name = req.body?.name;
    const { id } = req.params;
    if (!isUuid(id) || !text(name, 100)) { invalid(res); return; }
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    const { data, error } = await db.from("categories").update({ name: name.trim() }).eq("id", id)
      .select("id, name, slug").maybeSingle();
    if (error) { writeError(res, error); return; }
    if (!data) { res.status(404).json({ error: "category_not_found" }); return; }
    res.json({ category: data });
  });

  const saveProduct: RequestHandler = async (req, res) => {
    const create = req.method === "POST";
    const id = req.params.id;
    const changes = productChanges(req.body, create);
    if (!changes || (!create && !isUuid(id))) { invalid(res); return; }
    const db: ReturnType<typeof createDatabaseClient> = res.locals.db;
    if (typeof changes.image_path === "string") {
      const { data, error } = await db.storage.from("catalog-images").exists(changes.image_path);
      if (error && !String(error.message).match(/not found|does not exist/i)) throw error;
      if (!data) { invalid(res, "image_not_found"); return; }
    }
    const products = db.from("products");
    const query = create ? products.insert(changes) : products.update(changes).eq("id", id);
    const { data, error } = await query.select(productFields).maybeSingle();
    if (error) { writeError(res, error); return; }
    if (!data) { res.status(404).json({ error: "product_not_found" }); return; }
    res.status(create ? 201 : 200).json({ product: data });
  };
  router.post("/products", json({ limit: "32kb" }), saveProduct);
  router.patch("/products/:id", json({ limit: "32kb" }), saveProduct);
  return router;
}
