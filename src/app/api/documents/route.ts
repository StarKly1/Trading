import { NextResponse } from "next/server";
import { listFundDocuments } from "@/lib/fund-documents";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get("symbol") || undefined;
    const isin = searchParams.get("isin") || undefined;
    const documents = listFundDocuments({ symbol, isin });
    return NextResponse.json({ documents });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to list extracted documents" },
      { status: 500 }
    );
  }
}
