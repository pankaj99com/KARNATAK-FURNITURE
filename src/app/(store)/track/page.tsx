import { money, dateStr } from "@/components/ui";
import { track } from "@/server/actions/store";

export const metadata = { title: "Track order" };

export default async function TrackPage({ searchParams }: { searchParams: Promise<{ code?: string; m?: string }> }) {
  const sp = await searchParams;
  const result = sp.code && sp.m ? await track(sp.code.trim(), sp.m.trim()) : null;
  return (
    <div className="mx-auto max-w-md">
      <h1 className="mb-4 text-2xl font-bold">Track your order</h1>
      <form className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Order number</span>
          <input name="code" defaultValue={sp.code ?? ""} required className="input" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Last 4 digits of your mobile</span>
          <input name="m" defaultValue={sp.m ?? ""} required inputMode="numeric" pattern="\d{4}" maxLength={4} className="input" />
        </label>
        <button className="btn w-full">Track</button>
      </form>
      {result && !result.ok && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {result.error}
        </p>
      )}
      {result?.ok && (
        <div className="mt-4 space-y-1 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <div className="text-lg font-semibold">{result.code}</div>
          <div>
            Status: <strong>{result.stage}</strong>
          </div>
          <div>Placed: {dateStr(result.placed)}</div>
          {result.dueDate && <div>Expected: {dateStr(result.dueDate)}</div>}
          <div>
            Total {money(result.total)} · Paid {money(result.paid)} · Balance {money(result.total - result.paid)}
          </div>
        </div>
      )}
    </div>
  );
}
