import { CafePage } from "./cafe-page";
import { redirect } from "next/navigation";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ pedido?: string | string[] }> }) {
  const { pedido } = await searchParams;
  if (typeof pedido === "string" && pedido) redirect(`/historial/${encodeURIComponent(pedido)}`);
  return <CafePage view="cashier" />;
}
