"use client";

import { createContext, useContext } from "react";
import { translate, type Lang } from "@/lib/i18n";
import { KannadaDom } from "./KannadaDom";

const LangContext = createContext<Lang>("en");

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <LangContext.Provider value={lang}>
      {children}
      {lang === "kn" && <KannadaDom />}
    </LangContext.Provider>
  );
}

/** Client-side translator; falls back to the English text when there is no translation. */
export function useT() {
  const lang = useContext(LangContext);
  return (text: string) => translate(lang, text);
}

export const useLang = () => useContext(LangContext);
