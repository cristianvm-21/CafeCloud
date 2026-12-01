import { CafePage } from "../../cafe-page";

export default async function HistoryOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CafePage view="history" orderId={id} />;
}
