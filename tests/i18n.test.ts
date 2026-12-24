import { describe, expect, it } from "vitest";
import { parseLang, translate } from "@/lib/i18n";

describe("L1 interface language", () => {
  it("defaults to English and only switches for an explicit kn cookie", () => {
    expect(parseLang(undefined)).toBe("en");
    expect(parseLang("xx")).toBe("en");
    expect(parseLang("kn")).toBe("kn");
  });

  it("translates known text to Kannada and leaves everything else in English", () => {
    expect(translate("en", "Billing")).toBe("Billing");
    expect(translate("kn", "Billing")).toBe("ಬಿಲ್ಲಿಂಗ್");
    expect(translate("kn", "DUMMY-KFF/26-27/0001")).toBe("DUMMY-KFF/26-27/0001");
    expect(translate("kn", "Saved KFF/26-27/0002.")).toBe("ಉಳಿಸಲಾಗಿದೆ KFF/26-27/0002.");
  });

  it("handles punctuation, mixed text with numbers and dates, and keeps spacing", () => {
    expect(translate("kn", "Day Book →")).toBe("ದಿನಚರಿ ಪುಸ್ತಕ →");
    expect(translate("kn", " needs discount/margin approval")).toBe(" ರಿಯಾಯಿತಿ/ಮಾರ್ಜಿನ್ ಅನುಮೋದನೆ ಬೇಕು");
    expect(translate("kn", "3 days since last action")).toBe("ಕೊನೆಯ ಕ್ರಮದಿಂದ 3 ದಿನಗಳು");
    expect(translate("kn", "Due 10 Jan 2027")).toBe("ಬಾಕಿ ದಿನಾಂಕ 10 ಜನವರಿ 2027");
    expect(translate("kn", "01 Apr 2026 to 24 Dec 2026")).toBe("01 ಏಪ್ರಿಲ್ 2026 ರಿಂದ 24 ಡಿಸೆಂಬರ್ 2026");
    expect(translate("kn", "Ravi Kumar")).toBe("Ravi Kumar");
  });

  it("splits separators and translates patterned text", () => {
    expect(translate("kn", "Piece-rate ledger · main stage Structure")).toContain("ತುಂಡು-ದರ ಲೆಡ್ಜರ್ · ಮುಖ್ಯ ಹಂತ");
    expect(translate("kn", "This month (2026-12)")).toBe("ಈ ತಿಂಗಳು (2026-12)");
    expect(translate("kn", "Total 2026-12: ₹92,900 (excl. GST)")).toBe("ಒಟ್ಟು 2026-12: ₹92,900 (GST ಹೊರತುಪಡಿಸಿ)");
  });
});
