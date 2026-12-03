import { NextResponse } from "next/server";
import { isT212Configured, syncFromTrading212 } from "@/lib/t212";

export const dynamic = "force-dynamic";

export async function POST() {
  if (!isT212Configured()) {
    return NextResponse.json(
      {
        error:
          "Trading 212 API credentials are not set. Add T212_API_KEY and T212_API_SECRET to .env.local (or import a Trading 212 CSV in the Portugal IRS Tax Center).",
      },
      { status: 400 }
    );
  }

  try {
    const result = await syncFromTrading212();
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Trading 212 sync failed" },
      { status: 502 }
    );
  }
}
