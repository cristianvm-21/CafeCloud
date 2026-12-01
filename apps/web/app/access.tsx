"use client";

import { createClient } from "@supabase/supabase-js";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Workspace } from "./workspace";
import type { Profile, Store, View } from "./workspace";
import { LoadingScreen } from "./loading-screen";

type Settings = { apiUrl: string; supabaseUrl: string; publishableKey: string; view: View; orderId?: string };
let browserSession: { url: string; key: string; client: ReturnType<typeof createClient> } | null = null;

function sessionClient(url: string, key: string) {
  if (!url || !key) return null;
  if (typeof window === "undefined") return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  if (browserSession?.url !== url || browserSession.key !== key) {
    browserSession?.client.auth.stopAutoRefresh();
    browserSession = { url, key, client: createClient(url, key) };
  }
  return browserSession.client;
}

export function Access({ apiUrl, supabaseUrl, publishableKey, view, orderId }: Settings) {
  const supabase = useMemo(() => sessionClient(supabaseUrl, publishableKey), [supabaseUrl, publishableKey]);
  const [token, setToken] = useState("");
  const [userId, setUserId] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [accessFailure, setAccessFailure] = useState<{ token: string; message: string } | null>(null);
  const [account, setAccount] = useState<{ profile: Profile; stores: Store[] } | null>(null);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setToken(session?.access_token || "");
      setUserId(session?.user.id || "");
      setError("");
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!token) return;
    const request = new AbortController();
    const options = { headers: { Authorization: `Bearer ${token}` }, signal: request.signal };
    Promise.all([
      fetch(new URL("/v1/me", apiUrl), options),
      fetch(new URL("/v1/stores", apiUrl), options),
    ]).then(async ([identity, stores]) => {
      if (identity.status === 403) throw new Error("Tu usuario todavía no tiene un perfil asignado.");
      if (!identity.ok || !stores.ok) throw new Error("No se pudo consultar tu perfil y tus sedes.");
      const [{ profile }, { stores: locations }] = await Promise.all([identity.json(), stores.json()]);
      if (!request.signal.aborted) setAccount({ profile, stores: locations });
    }).catch((failure: unknown) => {
      if (!request.signal.aborted) {
        setAccessFailure({
          token,
          message: failure instanceof Error && failure.name !== "TypeError"
            ? failure.message : "No se pudo conectar con CaféCloud.",
        });
      }
    });
    return () => request.abort();
  }, [apiUrl, token]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const { error: failure } = await supabase.auth.signInWithPassword({
        email: String(fields.get("email")).trim(),
        password: String(fields.get("password")),
      });
      if (failure) setError("No se pudo iniciar sesión. Revisa el correo y la contraseña.");
    } catch {
      setError("No se pudo conectar con el servicio de inicio de sesión.");
    } finally {
      setBusy(false);
    }
  }

  const current = token && account?.profile.id === userId ? account : null;
  async function signOut() {
    const { error: failure } = await supabase!.auth.signOut({ scope: "local" });
    if (failure) throw failure;
    setAccount(null);
    setAccessFailure(null);
  }

  if (current) return <Workspace profile={current.profile} stores={current.stores}
    token={token} apiUrl={apiUrl} signOut={signOut} view={view} orderId={orderId} />;

  if (supabase && !ready) return <LoadingScreen message="Comprobando sesión…" />;
  if (token) {
    if (accessFailure?.token !== token) return <LoadingScreen message="Consultando sedes…" />;

    return (
      <main className="grid min-h-dvh place-items-center px-6 py-10 text-center">
        <section>
          <h1 className="font-serif text-4xl">CaféCloud</h1>
          <p className="mt-4 text-[#9a302d]" role="alert">{accessFailure.message}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button type="button" className="rounded-lg bg-[#54352a] px-4 py-2 font-semibold text-white"
              onClick={() => window.location.reload()}>Reintentar</button>
            <button type="button" className="rounded-lg border border-[#bda899] px-4 py-2 transition-colors hover:border-red-700 hover:bg-red-700 hover:text-white"
              onClick={() => void signOut().catch(() => setAccessFailure({ token, message: "No se pudo cerrar la sesión. Vuelve a intentarlo." }))}>
              Cerrar sesión
            </button>
          </div>
        </section>
      </main>
    );
  }

  const field = "w-full rounded-lg border border-[#bda899] bg-white px-3 py-2.5";
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center gap-12 px-6 py-12 md:grid-cols-2 md:items-center">
      <header>
        <p className="mb-3 text-sm font-bold uppercase tracking-widest text-[#774936]">El Patio del Café</p>
        <h1 className="font-serif text-6xl tracking-tight md:text-7xl">CaféCloud</h1>
        <p className="mt-4 text-lg text-[#634c40]">Acceso para el equipo de la cafetería.</p>
      </header>
    <section className="rounded-2xl border border-[#dfcfc2] bg-[#fffaf4] p-7 shadow-sm md:p-9">
      <h2 className="mb-6 font-serif text-3xl">Acceso del personal</h2>
      {!supabase && <p>El inicio de sesión aún no está configurado en este entorno.</p>}
      {supabase && (
        <form className="grid gap-4" onSubmit={signIn}>
          <label className="grid gap-1">Correo electrónico
            <input className={field} name="email" type="email" autoComplete="username" required />
          </label>
          <label className="grid gap-1">Contraseña
            <input className={field} name="password" type="password" autoComplete="current-password" required />
          </label>
          <button className="rounded-lg bg-[#54352a] px-4 py-3 font-semibold text-white disabled:opacity-60" disabled={busy}>
            {busy ? "Ingresando…" : "Iniciar sesión"}
          </button>
        </form>
      )}
      {error && <p className="mt-4 text-[#9a302d]" role="alert">{error}</p>}
    </section>
    </main>
  );
}
