import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { LANG_COOKIE, parseLang, translate, type Lang } from "./i18n";

/** The signed-in browser's interface language (English unless the user switched). */
export const getLang = cache(async (): Promise<Lang> => parseLang((await cookies()).get(LANG_COOKIE)?.value));

/** Server-side translator for the current request. */
export const getT = cache(async () => {
  const lang = await getLang();
  return (text: string) => translate(lang, text);
});
