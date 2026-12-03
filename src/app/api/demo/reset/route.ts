import { NextResponse } from "next/server";
import { resetToDemoData } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    resetToDemoData();
    return NextResponse.json({ ok: true, message: "Database restored to EUR ETF demo portfolio." });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to reset demo data" },
      { status: 500 }
    );
  }
}
