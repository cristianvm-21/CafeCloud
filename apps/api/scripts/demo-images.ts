import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createDatabaseClient } from "../src/supabase.ts";

const base = new URL("../../../assets/catalog/", import.meta.url);
const files = (await readdir(base)).filter((name) => /^[a-z0-9-]+\.webp$/.test(name)).sort();
assert.equal(files.length, 25);
const db = createDatabaseClient();
const bucket = db.storage.from("catalog-images");
const signatures = new Set<string>();
for (const file of files) {
  const bytes = await readFile(new URL(file, base));
  assert.equal(bytes.subarray(0, 4).toString(), "RIFF");
  assert.equal(bytes.subarray(8, 12).toString(), "WEBP");
  const hash = createHash("sha256").update(bytes).digest("hex");
  assert.ok(!signatures.has(hash), `Imagen duplicada: ${file}`);
  signatures.add(hash);

  const path = `demo/${file}`;
  const { error } = await bucket.upload(path, bytes, { contentType: "image/webp", upsert: true });
  if (error) throw error;
  const response = await fetch(bucket.getPublicUrl(path).data.publicUrl);
  assert.equal(response.status, 200, file);
  assert.match(response.headers.get("content-type") ?? "", /^image\/webp\b/);
  assert.equal(createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("hex"), hash, file);
}

console.info("25 imágenes WebP distintas verificadas por nombre y contenido en Supabase Storage.");
