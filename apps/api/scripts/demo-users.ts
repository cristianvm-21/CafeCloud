import type { User } from "@supabase/supabase-js";
import { createDatabaseClient } from "../src/supabase.ts";
import { demoEmail } from "./demo-email.ts";
import { employeeNames } from "./demo-names.ts";

const password = process.env.DEMO_USER_PASSWORD;
if (!password || password.length < 12) {
  throw new Error("Define DEMO_USER_PASSWORD con al menos 12 caracteres.");
}

const db = createDatabaseClient();
const { data: stores, error: storesError } = await db.from("stores")
  .select("id, code").in("code", Array.from({ length: 10 }, (_, i) => `sede-${String(i + 1).padStart(2, "0")}`))
  .order("code");
if (storesError || stores.length !== 10) throw new Error("Aplica 01-catalog-and-stores.sql primero.");

const usersByEmail = new Map<string, User>();
for (let page = 1; ; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
  if (error) throw error;
  for (const user of data.users) {
    if (user.email) usersByEmail.set(user.email.toLowerCase(), user);
  }
  if (!data.nextPage) break;
}

const profiles = [
  ...employeeNames.map(([name, last_name], index) => {
    const store = stores[Math.floor(index / 3)];
    return {
      code: `demo-${store.code.slice(-2)}-${index % 3 + 1}`,
      data: { name, last_name, role: "employee", store_id: store.id },
    };
  }),
  { code: "demo-admin", data: { name: "Julián Suárez", last_name: "González", role: "admin", store_id: null } },
];

if (new Set(profiles.map(({ code }) => demoEmail(code))).size !== profiles.length) {
  throw new Error("Hay correos profesionales repetidos en la lista de cuentas.");
}

for (const { code, data: profile } of profiles) {
  const email = demoEmail(code);
  const addresses = [email, `${code}@cafecloud.example`];
  if (profile.role === "employee") addresses.push(`empleado-${code.slice(5)}@cafecloud.com`);
  const candidates = addresses.map((address) => usersByEmail.get(address));
  if (new Set(candidates.flatMap((user) => user ? [user.id] : [])).size > 1) {
    throw new Error(`Hay varias cuentas para ${code}. Revisa sus UUID antes de continuar.`);
  }
  let user = candidates.find((candidate) => candidate !== undefined);
  if (user && user.app_metadata.cafecloud_demo_code !== code) {
    throw new Error(`La cuenta ${email} existe y carece de la marca de CaféCloud.`);
  }
  if (!user) {
    const result = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { cafecloud_demo_code: code },
    });
    if (result.error) throw result.error;
    user = result.data.user;
  }

  const { data: existing, error: profileError } = await db.from("profiles")
    .select("role, store_id").eq("id", user.id).maybeSingle();
  if (profileError) throw profileError;
  if (existing && (existing.role !== profile.role || existing.store_id !== profile.store_id)) {
    throw new Error(`La cuenta ${email} ya está vinculada a otro perfil.`);
  }
  if (user.email?.toLowerCase() !== email) {
    const { error } = await db.auth.admin.updateUserById(user.id, { email, email_confirm: true });
    if (error) throw error;
  }
  if (!existing) {
    const { error } = await db.from("profiles").insert({ id: user.id, ...profile });
    if (error) throw error;
  }
}

console.info("31 identidades demo vinculadas a perfiles (30 empleados y 1 administrador).");
