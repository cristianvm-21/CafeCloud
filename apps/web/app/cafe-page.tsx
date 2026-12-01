import { connection } from "next/server";
import { Access } from "./access";
import type { View } from "./workspace";

export async function CafePage({ view, orderId }: { view: View; orderId?: string }) {
  await connection();
  return <Access view={view} orderId={orderId}
    apiUrl={process.env.CAFE_PUBLIC_API_URL || "http://127.0.0.1:4000"}
    supabaseUrl={process.env.CAFE_PUBLIC_SUPABASE_URL || ""}
    publishableKey={process.env.CAFE_PUBLIC_SUPABASE_PUBLISHABLE_KEY || ""}
  />;
}
