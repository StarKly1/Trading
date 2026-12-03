import { NextResponse } from "next/server";
import { deleteFundDocument } from "@/lib/fund-documents";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const deleted = deleteFundDocument(id);
    if (!deleted) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to delete document" },
      { status: 500 }
    );
  }
}
