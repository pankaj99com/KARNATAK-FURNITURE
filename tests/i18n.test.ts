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
});
