"use client";

import { useT } from "./LangProvider";

export function PrintButton() {
  const t = useT();
  return (
    <button type="button" className="btn-secondary" onClick={() => window.print()}>
      🖨️ {t("Print / Save as PDF")}
    </button>
  );
}
