export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok", revision: process.env.K_REVISION ?? null },
    { headers: { "Cache-Control": "no-store" } });
}
