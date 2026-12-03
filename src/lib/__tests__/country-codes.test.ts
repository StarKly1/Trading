import { describe, expect, it } from "vitest";
import {
  getPtCountryByCodePt,
  getPtCountryByIso2,
  getPtCountryFromIsin,
} from "../country-codes";

describe("country-codes", () => {
  it("maps standard ISIN prefixes to Autoridade Tributária numeric country codes", () => {
    expect(getPtCountryFromIsin("IE00BK5BQT80")).toMatchObject({ iso2: "IE", codePt: "372" });
    expect(getPtCountryFromIsin("US5949181045")).toMatchObject({ iso2: "US", codePt: "840" });
    expect(getPtCountryFromIsin("NL0010273215")).toMatchObject({ iso2: "NL", codePt: "528" });
    expect(getPtCountryFromIsin("FR0000121014")).toMatchObject({ iso2: "FR", codePt: "250" });
    expect(getPtCountryFromIsin("DE0007164600")).toMatchObject({ iso2: "DE", codePt: "276" });
    expect(getPtCountryFromIsin("PTEDP0AM0009")).toMatchObject({ iso2: "PT", codePt: "620" });
    expect(getPtCountryFromIsin("CY0100010111")).toMatchObject({ iso2: "CY", codePt: "196" });
  });

  it("falls back to 999 for unknown or empty ISINs", () => {
    expect(getPtCountryFromIsin("ZZ1234567890")).toMatchObject({ iso2: "ZZ", codePt: "999" });
    expect(getPtCountryFromIsin("")).toMatchObject({ iso2: "XX", codePt: "999" });
    expect(getPtCountryFromIsin(null)).toMatchObject({ iso2: "XX", codePt: "999" });
  });

  it("resolves countries by ISO2 and PT numeric code", () => {
    expect(getPtCountryByIso2("cy")).toMatchObject({ iso2: "CY", codePt: "196", namePt: "Chipre" });
    expect(getPtCountryByCodePt("196")).toMatchObject({ iso2: "CY", codePt: "196" });
    expect(getPtCountryByCodePt("620")).toMatchObject({ iso2: "PT", codePt: "620" });
  });
});
