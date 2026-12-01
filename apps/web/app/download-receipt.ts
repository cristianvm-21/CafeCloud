import type { Api } from "./workspace";

export async function downloadReceipt(api: Api, orderId: string) {
  const response = await api(`/v1/orders/${encodeURIComponent(orderId)}/receipt`);
  if (!response.ok) throw new Error("No se pudo descargar el recibo.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `recibo-${orderId}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
