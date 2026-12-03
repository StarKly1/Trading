import { NextResponse } from "next/server";
import { applyFundDocumentToHoldings } from "@/lib/fund-documents";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    let targetSymbol: string | undefined;
    try {
      const body = (await request.json()) as { targetSymbol?: string };
      if (body?.targetSymbol && typeof body.targetSymbol === "string") {
        targetSymbol = body.targetSymbol;
      }
    } catch {
      // empty body is fine
    }

    const result = applyFundDocumentToHoldings(id, targetSymbol);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to apply document metadata" },
      { status: 400 }
    );
  }
}
