import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { slug?: unknown } | null;
  const slug = typeof body?.slug === "string" ? body.slug : null;

  if (!slug) {
    return NextResponse.json({ error: "slug required" }, { status: 400 });
  }

  // Clicks are not stored yet (CC-665 D). The route reads and logs nothing about
  // the visitor, and says so instead of pretending that the click was recorded.
  return NextResponse.json({ ok: true, recorded: false });
}
