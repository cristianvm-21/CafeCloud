import { PDFDocument, StandardFonts, grayscale } from "pdf-lib";
import type { Color, PDFFont, PDFPage } from "pdf-lib";
import type { Order } from "./sales.ts";

const width = 80 * 72 / 25.4;
const margin = 13;
const contentWidth = width - 2 * margin;
const ink = grayscale(0.08);
const muted = grayscale(0.32);
const border = grayscale(0.68);
const panel = grayscale(0.95);
const money = (cents: number) => `S/ ${(cents / 100).toFixed(2)}`;
const date = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima",
});
const paymentNames = { efectivo: "Efectivo", tarjeta: "Tarjeta", yape: "Yape", plin: "Plin" };

type TextStyle = {
  font: PDFFont;
  size: number;
  color?: Color;
  align?: "left" | "center" | "right";
};

function wrap(text: string, font: PDFFont, size: number, maxWidth: number) {
  const fits = (value: string) => font.widthOfTextAtSize(value, size) <= maxWidth;
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of word) {
      if (line && !fits(line + character)) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function receiptPdf(order: Order) {
  const totalCents = Math.round(order.total * 100);
  const amounts = order.items.map((item) => item.quantity * item.unit_price_cents);
  if (!amounts.length || amounts.reduce((sum, amount) => sum + amount, 0) !== totalCents) {
    throw new Error("Importe histórico inconsistente.");
  }

  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const monoBold = await pdf.embedFont(StandardFonts.CourierBold);
  const charset = new Set(regular.getCharacterSet());
  const clean = (value: string) => Array.from(value.normalize("NFC").replace(/\s+/g, " ").trim(), (character) =>
    charset.has(character.codePointAt(0)!) ? character : "?").join("");
  const draw: ((page: PDFPage, height: number) => void)[] = [];
  let top = margin;

  function textLine(value: string, y: number, x: number, available: number, style: TextStyle) {
    if (!value) return;
    const { font, size, align, color = ink } = style;
    const remaining = available - font.widthOfTextAtSize(value, size);
    const offset = align === "right" ? remaining : align === "center" ? remaining / 2 : 0;
    draw.push((page, height) => page.drawText(value, { x: x + offset, y: height - y - size, font, size, color }));
  }

  function block(value: string, y: number, x: number, available: number, style: TextStyle) {
    const lines = wrap(clean(value), style.font, style.size, available);
    const lineHeight = style.size + 3;
    lines.forEach((line, index) => textLine(line, y + index * lineHeight, x, available, style));
    return lines.length * lineHeight;
  }

  function centered(value: string, style: TextStyle) {
    top += block(value, top, margin, contentWidth, { ...style, align: "center" });
  }

  function box(x: number, y: number, boxWidth: number, boxHeight: number, outlined = false) {
    draw.push((page, height) => page.drawRectangle({
      x, y: height - y - boxHeight, width: boxWidth, height: boxHeight, color: panel,
      ...(outlined ? { borderColor: border, borderWidth: 0.5 } : {}),
    }));
  }

  function rule(y: number, solid = false) {
    draw.push((page, height) => page.drawLine({
      start: { x: margin, y: height - y },
      end: { x: width - margin, y: height - y },
      color: solid ? ink : border, thickness: solid ? 1 : 0.6,
      ...(solid ? {} : { dashArray: [2, 2] }),
    }));
  }

  function pair(label: string, value: string, style: TextStyle = { font: regular, size: 9 }) {
    textLine(label, top, margin, 61, { font: bold, size: 8.5, color: muted });
    top += Math.max(11, block(value, top, margin + 64, contentWidth - 64, { ...style, align: "right" })) + 3;
  }

  pdf.setTitle(`CaféCloud - Recibo ${order.id}`);
  centered("EL PATIO DEL CAFÉ", { font: bold, size: 15 });
  centered(order.store.name, { font: regular, size: 10, color: muted });
  top += 8;
  centered("RECIBO DE VENTA", { font: bold, size: 11 });
  top += 3;
  const badge = "Sin validez tributaria";
  const badgeWidth = regular.widthOfTextAtSize("Demostrativo · Sin validez tributaria", 8) + 14;
  box((width - badgeWidth) / 2, top, badgeWidth, 15);
  textLine(badge, top + 3, margin, contentWidth, { font: regular, size: 8, align: "center", color: muted });
  top += 24;
  rule(top);
  top += 9;

  pair("Pedido", `#${order.id.slice(0, 8).toUpperCase()}`, { font: monoBold, size: 13 });
  top += block(order.id, top - 2, margin, contentWidth, { font: mono, size: 7.5, align: "right", color: muted }) + 3;
  pair("Fecha", date.format(new Date(order.created_at)));
  pair("Empleado", [order.employee.name, order.employee.last_name].filter(Boolean).join(" "));
  pair("Cliente", order.customer_name);
  top += 4;

  const notes = clean(order.notes);
  if (notes) {
    const noteLines = wrap(notes, regular, 9, contentWidth - 16);
    const boxHeight = 23 + noteLines.length * 12;
    box(margin, top, contentWidth, boxHeight, true);
    textLine("Indicaciones", top + 7, margin + 8, contentWidth - 16, { font: bold, size: 9 });
    noteLines.forEach((line, index) =>
      textLine(line, top + 19 + index * 12, margin + 8, contentWidth - 16, { font: regular, size: 9 }));
    top += boxHeight + 9;
  }

  const quantityWidth = 24;
  const subtotalWidth = Math.max(52, ...amounts.map((amount) => mono.widthOfTextAtSize(money(amount), 9)));
  const descriptionX = margin + quantityWidth + 5;
  const subtotalX = width - margin - subtotalWidth;
  const descriptionWidth = subtotalX - 6 - descriptionX;
  rule(top);
  top += 8;
  const tableHeader = { font: bold, size: 8, color: muted };
  textLine("Cant.", top, margin, quantityWidth, tableHeader);
  textLine("Descripción", top, descriptionX, descriptionWidth, tableHeader);
  textLine("Subtotal", top, subtotalX, subtotalWidth, { ...tableHeader, align: "right" });
  top += 14;
  rule(top);
  top += 7;

  for (const [index, item] of order.items.entries()) {
    textLine(`${item.quantity}x`, top, margin, quantityWidth, { font: mono, size: 9 });
    textLine(money(amounts[index]), top, subtotalX, subtotalWidth, { font: mono, size: 9, align: "right" });
    const nameHeight = block(item.product_name, top, descriptionX, descriptionWidth, { font: bold, size: 9.5 });
    const detailHeight = block(`${item.presentation} · ${money(item.unit_price_cents)} c/u`,
      top + nameHeight, descriptionX, descriptionWidth, { font: regular, size: 8, color: muted });
    top += Math.max(12, nameHeight + detailHeight) + 6;
    if (index < order.items.length - 1) {
      rule(top);
      top += 6;
    }
  }

  rule(top, true);
  top += 9;
  textLine("TOTAL", top + 5, margin, 44, { font: bold, size: 10 });
  textLine(money(totalCents), top, margin + 46, contentWidth - 46, { font: monoBold, size: 17, align: "right" });
  top += 24;
  pair("Método de pago", paymentNames[order.payment_method], { font: bold, size: 9 });
  top += 5;
  rule(top);
  top += 9;
  centered("¡Gracias por tu preferencia!", { font: bold, size: 9 });
  centered("CaféCloud · 1 / 1", { font: regular, size: 7.5, color: muted });

  const height = top + margin - 3;
  const page = pdf.addPage([width, height]);
  draw.forEach((operation) => operation(page, height));
  return pdf.save();
}
