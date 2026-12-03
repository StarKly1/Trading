import { NextResponse } from "next/server";
import { deletePortfolioBrief } from "@/lib/portfolio-brief";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const deleted = deletePortfolioBrief(id);
    if (!deleted) {
      return NextResponse.json({ error: "Brief not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to delete brief" },
      { status: 500 }
    );
  }
}
