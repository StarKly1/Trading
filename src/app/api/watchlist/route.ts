import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getQuotesBatch, resolveYahooSymbolByIsin } from "@/lib/yahoo";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDb();
    const rows = db
      .prepare("SELECT yahoo_symbol, name, isin, asset_type, added_at FROM watchlist ORDER BY added_at ASC")
      .all() as Array<Record<string, unknown>>;

    const symbols = rows.map((r) => String(r.yahoo_symbol));
    const quotes = await getQuotesBatch(symbols);

    const items = rows.map((r) => {
      const sym = String(r.yahoo_symbol);
      const q = quotes.get(sym);
      return {
        yahooSymbol: sym,
        name: q?.name && q.source !== "fallback" ? q.name : String(r.name),
        isin: r.isin ? String(r.isin) : null,
        assetType: String(r.asset_type || "ETF"),
        addedAt: String(r.added_at),
        price: q ? Number(q.price.toFixed(2)) : undefined,
        currency: q?.currency || "EUR",
        dayChangePct: q ? Number(q.changePct.toFixed(2)) : 0,
        dayChangeAbs: q ? Number(q.changeAbs.toFixed(2)) : 0,
      };
    });

    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to load watchlist" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      symbol?: string;
      name?: string;
      isin?: string;
      assetType?: string;
    };

    const rawInput = (body.symbol || "").trim().toUpperCase();
    if (!rawInput) {
      return NextResponse.json({ error: "Ticker or ISIN is required." }, { status: 400 });
    }

    let yahooSymbol = rawInput;
    let isin: string | null = body.isin?.trim().toUpperCase() || null;

    if (/^[A-Z]{2}[A-Z0-9]{10}$/.test(rawInput)) {
      isin = rawInput;
      yahooSymbol = await resolveYahooSymbolByIsin(rawInput);
    }

    const quotes = await getQuotesBatch([yahooSymbol]);
    const q = quotes.get(yahooSymbol);
    const resolvedName = body.name?.trim() || q?.name || yahooSymbol;
    const assetType =
      body.assetType ||
      (q?.quoteType === "ETF" || q?.quoteType === "MUTUALFUND" ? "ETF" : "STOCK");

    const db = getDb();
    db.prepare(
      `INSERT INTO watchlist (yahoo_symbol, name, isin, asset_type, added_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(yahoo_symbol) DO UPDATE SET name = excluded.name, isin = COALESCE(excluded.isin, watchlist.isin)`
    ).run(yahooSymbol, resolvedName, isin, assetType, new Date().toISOString());

    return NextResponse.json({
      ok: true,
      item: {
        yahooSymbol,
        name: resolvedName,
        isin,
        assetType,
        price: q ? Number(q.price.toFixed(2)) : undefined,
        currency: q?.currency || "EUR",
        dayChangePct: q ? Number(q.changePct.toFixed(2)) : 0,
        dayChangeAbs: q ? Number(q.changeAbs.toFixed(2)) : 0,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to add watchlist symbol" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const symbol = (searchParams.get("symbol") || "").trim().toUpperCase();
    if (!symbol) {
      return NextResponse.json({ error: "Missing symbol query param." }, { status: 400 });
    }
    const db = getDb();
    db.prepare("DELETE FROM watchlist WHERE UPPER(yahoo_symbol) = ?").run(symbol);
    return NextResponse.json({ ok: true, removed: symbol });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message || "Failed to remove watchlist symbol" },
      { status: 500 }
    );
  }
}
