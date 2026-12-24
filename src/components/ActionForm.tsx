"use client";

import { useActionState, useEffect, useRef } from "react";
import type { ActionState } from "@/server/action";
import { useT } from "./LangProvider";

type Props = {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  submitLabel?: string;
  submitClass?: string;
  className?: string;
  confirm?: string;
  resetOnSuccess?: boolean;
  inline?: boolean;
};

/** Form wrapper for server actions: pending state, error/success message, optional confirmation. */
export function ActionForm({ action, children, submitLabel = "Save", submitClass = "btn", className = "", confirm, resetOnSuccess = true, inline }: Props) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  const t = useT();
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      action={formAction}
      className={inline ? `flex flex-wrap items-end gap-2 ${className}` : `space-y-3 ${className}`}
      onSubmit={(e) => {
        if (confirm && !window.confirm(t(confirm))) e.preventDefault();
      }}
    >
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={submitClass} disabled={pending}>
          {pending ? t("Working…") : t(submitLabel)}
        </button>
        {state?.error && (
          <span role="alert" className="rounded-md bg-red-50 px-2 py-1 text-sm font-semibold text-red-800">
            {t(state.error)}
          </span>
        )}
        {state?.ok && state.message && (
          <span role="status" className="rounded-md bg-emerald-50 px-2 py-1 text-sm font-semibold text-emerald-800">
            {t(state.message)}
          </span>
        )}
      </div>
    </form>
  );
}
