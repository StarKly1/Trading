import { NextResponse } from "next/server";
import { importTrading212Csv } from "@/lib/csv-parser";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let csvText = "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!file || typeof file === "string") {
        return NextResponse.json({ error: "No CSV file provided under 'file' field." }, { status: 400 });
      }
      csvText = await file.text();
    } else if (contentType.includes("application/json")) {
      const body = (await request.json()) as { csv?: string };
      csvText = body.csv || "";
    } else {
      csvText = await request.text();
    }

    if (!csvText.trim()) {
      return NextResponse.json({ error: "Uploaded CSV content is empty." }, { status: 400 });
    }

    const summary = await importTrading212Csv(csvText);
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to import Trading 212 CSV" },
      { status: 400 }
    );
  }
}
