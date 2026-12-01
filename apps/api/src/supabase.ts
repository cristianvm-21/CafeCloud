import { createClient } from "@supabase/supabase-js";

const auth = { autoRefreshToken: false, persistSession: false };

export function createDatabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Configura SUPABASE_URL y SUPABASE_SECRET_KEY.");

  return createClient(url, key, { auth });
}

export function createAuthClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Configura SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY.");

  return createClient(url, key, { auth });
}

export function catalogImageUrl(db: ReturnType<typeof createDatabaseClient>, path: string) {
  const { data: { publicUrl } } = db.storage.from("catalog-images").getPublicUrl(path);
  const publicOrigin = process.env.SUPABASE_PUBLIC_URL;
  return publicOrigin ? new URL(new URL(publicUrl).pathname, publicOrigin).href : publicUrl;
}
