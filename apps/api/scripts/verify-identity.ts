import assert from "node:assert/strict";
import { demoEmail } from "./demo-email.ts";
import { createAuthClient, createDatabaseClient } from "../src/supabase.ts";

const baseUrl = process.env.API_URL || "http://127.0.0.1:4000";
const password = process.env.DEMO_USER_PASSWORD;
assert.ok(password, "Define DEMO_USER_PASSWORD.");

function api(path: string, token?: string) {
  return fetch(new URL(path, baseUrl), {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
}

async function tokenFor(code: string) {
  const { data, error } = await createAuthClient().auth.signInWithPassword({
    email: demoEmail(code), password: password!,
  });
  if (error) throw error;
  return data.session.access_token;
}

assert.equal((await api("/health")).status, 200);
assert.equal((await api("/v1/stores")).status, 401);
assert.equal((await api("/v1/me", "sesion-invalida")).status, 401);
console.info("Sin token y con token inválido: 401.");

const admin = await tokenFor("demo-admin");
const adminProfile = await api("/v1/me", admin);
assert.equal(adminProfile.status, 200);
assert.equal((await adminProfile.json()).profile.role, "admin");
const allStores = await api("/v1/stores", admin);
assert.equal(allStores.status, 200);
assert.deepEqual(
  (await allStores.json()).stores.map((store: { code: string }) => store.code),
  Array.from({ length: 10 }, (_, index) => `sede-${String(index + 1).padStart(2, "0")}`),
);
console.info("Administrador autenticado: las diez sedes de PostgreSQL.");

for (const code of ["sede-01", "sede-02"]) {
  const employee = await tokenFor(`demo-${code.slice(-2)}-1`);
  const identity = await api("/v1/me", employee);
  assert.equal(identity.status, 200);
  const { profile } = await identity.json();
  assert.equal(profile.role, "employee");
  const ownStore = await api("/v1/stores", employee);
  assert.equal(ownStore.status, 200);
  const { stores } = await ownStore.json();
  assert.equal(stores.length, 1);
  assert.equal(stores[0].id, profile.store_id);
  assert.equal(stores[0].code, code);
}
console.info("Empleados autenticados de dos sedes: cada uno recibe solo su propia sede.");

const db = createDatabaseClient();
const email = `verification-${crypto.randomUUID()}@cafecloud.example`;
const temporaryPassword = crypto.randomUUID();
const created = await db.auth.admin.createUser({
  email, password: temporaryPassword, email_confirm: true,
});
if (created.error) throw created.error;
try {
  const authClient = createAuthClient();
  const signIn = await authClient.auth.signInWithPassword({ email, password: temporaryPassword });
  if (signIn.error) throw signIn.error;
  assert.equal((await api("/v1/me", signIn.data.session.access_token)).status, 403);
  const direct = await authClient.from("stores").select("id");
  assert.equal(direct.error?.code, "42501");
  console.info("Identidad válida sin perfil: 403. Acceso directo a tablas: denegado.");
} finally {
  const deletion = await db.auth.admin.deleteUser(created.data.user.id);
  if (deletion.error) {
    console.error("No se pudo retirar la identidad temporal.", deletion.error.code);
    process.exitCode = 1;
  }
}
