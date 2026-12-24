import { LANGS } from "@/lib/i18n";
import { getLang } from "@/lib/lang";
import { setLanguage } from "@/server/actions/lang";

/** "English | ಕನ್ನಡ" switch. `tone` adapts it to dark (sidebar) or light backgrounds. */
export async function LanguageSwitch({ tone = "light" }: { tone?: "light" | "dark" }) {
  const lang = await getLang();
  return (
    <form action={setLanguage} className="inline-flex rounded-full p-0.5 text-sm" style={{ background: tone === "dark" ? "rgba(255,255,255,0.12)" : "#efe7dc" }} aria-label="Language">
      {LANGS.map((l) => (
        <button
          key={l.id}
          name="lang"
          value={l.id}
          aria-pressed={lang === l.id}
          className={`min-h-[36px] rounded-full px-3 font-semibold transition ${
            lang === l.id ? (tone === "dark" ? "bg-accent text-brand-dark" : "bg-brand text-white shadow") : tone === "dark" ? "text-white/85 hover:text-white" : "text-slate-700 hover:text-slate-900"
          }`}
        >
          {l.label}
        </button>
      ))}
    </form>
  );
}
