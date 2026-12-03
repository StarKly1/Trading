import { NextResponse } from "next/server";
import {
  buildSavingsGuardrailTelemetry,
  saveTelemetrySettings,
} from "@/lib/savings-guardrails";
import type { TelemetrySettings } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const telemetry = await buildSavingsGuardrailTelemetry();
    return NextResponse.json(telemetry);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to compute savings & guardrail telemetry." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Partial<TelemetrySettings>;
    saveTelemetrySettings(body);
    const telemetry = await buildSavingsGuardrailTelemetry();
    return NextResponse.json(telemetry);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to save telemetry settings." },
      { status: 400 }
    );
  }
}
