/**
 * Imports Tally masters (groups + ledgers) from an Excel export such as Master_Converted.xlsx.
 * Re-running is safe: ledgers are matched by Tally GUID, then by name, and updated in place.
 * Sundry Debtors become customers and Sundry Creditors become suppliers, so billing can use them at once.
 */
import { eq } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import { loadConfig } from "@/lib/config";
import { stateCodeOf } from "@/lib/gst-states";
import { readXlsx, type Sheet } from "@/lib/xlsx";
import { ensureChartOfAccounts } from "./ledger";

type Nature = "asset" | "liability" | "income" | "expense";

export type ImportSummary = {
  company: string | null;
  groupsCreated: number;
  ledgersCreated: number;
  ledgersUpdated: number;
  customersCreated: number;
  suppliersCreated: number;
  skipped: string[];
};

function table(sheet: Sheet | undefined) {
  if (!sheet || !sheet.rows.length) return [];
  const head = sheet.rows[0].map((h) => (h ?? "").trim());
  return sheet.rows.slice(1).map((r) => {
    const o: Record<string, string> = {};
    head.forEach((h, i) => {
      const v = r[i];
      if (h && v != null && String(v).trim() !== "") o[h] = String(v).trim();
    });
    return o;
  });
}

const yes = (v?: string) => /^yes$/i.test(v ?? "");

/** Tally keeps dated history (e.g. a changed state); the converter joins it with " | ", oldest first. */
const latest = (v?: string) => {
  const last = v?.split(" | ").pop()?.trim();
  return last || null;
};

/** Tally stores a debit opening balance as a negative number. */
function openingFromTally(v?: string) {
  if (!v) return 0;
  const n = Number(v.replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? -Math.round(n * 100) : 0;
}

export async function importTallyMasters(db: DB, data: Uint8Array): Promise<ImportSummary> {
  const sheets = readXlsx(data);
  const find = (n: string) => sheets.find((x) => x.name.toLowerCase() === n.toLowerCase());
  const groupsT = table(find("Groups"));
  const ledgersT = table(find("Ledgers"));
  if (!ledgersT.length) throw new Error('No "Ledgers" sheet found. Export masters from Tally and convert them to Excel first.');
  const summaryT = table(find("Summary"));
  const company = summaryT[0]?.["Company"] ?? null;
  const business = loadConfig().business.stateCode;
  const out: ImportSummary = { company, groupsCreated: 0, ledgersCreated: 0, ledgersUpdated: 0, customersCreated: 0, suppliersCreated: 0, skipped: [] };

  await db.transaction(async (tx) => {
    await ensureChartOfAccounts(tx);

    /* Groups: add any custom group, resolving parents over several passes. */
    const groups = await tx.select().from(s.accountGroups);
    const byName = new Map(groups.map((g) => [g.name.toLowerCase(), g]));
    let pending = groupsT.filter((g) => g["GROUP@NAME"] && !byName.has(g["GROUP@NAME"].toLowerCase()));
    for (let pass = 0; pass < 6 && pending.length; pass++) {
      const left: typeof pending = [];
      for (const g of pending) {
        const parentName = g["GROUP/PARENT"];
        const parent = parentName ? byName.get(parentName.toLowerCase()) : undefined;
        if (parentName && !parent) {
          left.push(g);
          continue;
        }
        const rev = yes(g["GROUP/ISREVENUE"]);
        const dp = yes(g["GROUP/ISDEEMEDPOSITIVE"]);
        const nature: Nature = parent?.nature ?? (rev ? (dp ? "expense" : "income") : dp ? "asset" : "liability");
        const [row] = await tx
          .insert(s.accountGroups)
          .values({ name: g["GROUP@NAME"], parentId: parent?.id ?? null, nature, affectsGrossProfit: parent?.affectsGrossProfit ?? yes(g["GROUP/AFFECTSGROSSPROFIT"]), sort: 100 })
          .returning();
        byName.set(row.name.toLowerCase(), row);
        out.groupsCreated++;
      }
      pending = left;
    }
    for (const g of pending) out.skipped.push(`Group "${g["GROUP@NAME"]}" – parent "${g["GROUP/PARENT"]}" not found`);

    /* Descendants of a group, for debtor/creditor detection. */
    const all = [...byName.values()];
    const under = (root: string) => {
      const r = byName.get(root.toLowerCase());
      const ids = new Set<number>(r ? [r.id] : []);
      let grew = true;
      while (grew) {
        grew = false;
        for (const g of all)
          if (g.parentId != null && ids.has(g.parentId) && !ids.has(g.id)) {
            ids.add(g.id);
            grew = true;
          }
      }
      return ids;
    };
    const debtorGroups = under("Sundry Debtors");
    const creditorGroups = under("Sundry Creditors");

    const existing = await tx.select().from(s.ledgers);
    const byGuid = new Map(existing.filter((l) => l.tallyGuid).map((l) => [l.tallyGuid!, l]));
    const byLedgerName = new Map(existing.map((l) => [l.name.toLowerCase(), l]));

    for (const r of ledgersT) {
      const name = r["LEDGER@NAME"];
      if (!name) continue;
      const parent = r["LEDGER/PARENT"];
      const group = parent ? byName.get(parent.toLowerCase()) : byName.get(/profit\s*&\s*loss/i.test(name) ? "reserves & surplus" : "suspense a/c");
      if (!group) {
        out.skipped.push(`Ledger "${name}" – group "${parent}" not found`);
        continue;
      }
      const gstin = latest(r["LEDGER/LEDGSTREGDETAILS.LIST/GSTIN"] || r["LEDGER/PARTYGSTIN"]);
      const state = latest(r["LEDGER/LEDMAILINGDETAILS.LIST/STATE"] || r["LEDGER/LEDGSTREGDETAILS.LIST/STATE"] || r["LEDGER/LEDGSTREGDETAILS.LIST/PLACEOFSUPPLY"] || r["LEDGER/PRIORSTATENAME"]);
      const mobile = latest(r["LEDGER/LEDGERMOBILE"] || r["LEDGER/CONTACTDETAILS.LIST/PHONENUMBER"] || r["LEDGER/LEDGERPHONE"]);
      const address = (r["LEDGER/LEDMAILINGDETAILS.LIST/ADDRESS.LIST/ADDRESS"] || r["LEDGER/ADDRESS.LIST/ADDRESS"] || "").replace(/\s*\|\s*/g, ", ") || null;
      const rate = Number(r["LEDGER/RATEOFTAXCALCULATION"]);
      const details = {
        groupId: group.id,
        mailingName: latest(r["LEDGER/LEDMAILINGDETAILS.LIST/MAILINGNAME"]) || name,
        address,
        state,
        stateCode: stateCodeOf(state, gstin) ?? (state ? null : business),
        pincode: latest(r["LEDGER/LEDMAILINGDETAILS.LIST/PINCODE"]),
        gstin,
        gstRegType: latest(r["LEDGER/LEDGSTREGDETAILS.LIST/GSTREGISTRATIONTYPE"] || r["LEDGER/GSTREGISTRATIONTYPE"]),
        mobile,
        email: r["LEDGER/EMAIL"] || null,
        gstDutyHead: r["LEDGER/GSTDUTYHEAD"] || null,
        taxRatePercent: Number.isFinite(rate) && rate > 0 ? rate : null,
        billwise: yes(r["LEDGER/ISBILLWISEON"]),
        tallyGuid: r["LEDGER/GUID"] || null,
      };
      const opening = r["LEDGER/OPENINGBALANCE"];
      let led = (details.tallyGuid && byGuid.get(details.tallyGuid)) || byLedgerName.get(name.toLowerCase());
      if (led) {
        const patch: Partial<typeof s.ledgers.$inferInsert> = { ...details };
        if (led.system === "pl") delete patch.groupId;
        if (opening != null) patch.openingPaise = openingFromTally(opening);
        await tx.update(s.ledgers).set(patch).where(eq(s.ledgers.id, led.id));
        led = { ...led, ...patch } as typeof led;
        out.ledgersUpdated++;
      } else {
        [led] = await tx
          .insert(s.ledgers)
          .values({ name, ...details, openingPaise: openingFromTally(opening) })
          .returning();
        out.ledgersCreated++;
      }
      byLedgerName.set(name.toLowerCase(), led);
      if (details.tallyGuid) byGuid.set(details.tallyGuid, led);

      if (debtorGroups.has(group.id) && !led.system) {
        const values = { name: details.mailingName, mobile: mobile ?? "", address, stateCode: details.stateCode ?? business, gstin };
        if (led.customerId) await tx.update(s.customers).set(values).where(eq(s.customers.id, led.customerId));
        else {
          const [c] = await tx
            .insert(s.customers)
            .values({ ...values, source: "other" })
            .returning();
          await tx.update(s.ledgers).set({ customerId: c.id }).where(eq(s.ledgers.id, led.id));
          out.customersCreated++;
        }
      } else if (creditorGroups.has(group.id) && !led.system) {
        const values = { name, mobile, gstin };
        if (led.supplierId) await tx.update(s.suppliers).set(values).where(eq(s.suppliers.id, led.supplierId));
        else {
          const [existingSup] = await tx.select().from(s.suppliers).where(eq(s.suppliers.name, name));
          const sup = existingSup ?? (await tx.insert(s.suppliers).values(values).returning())[0];
          if (!existingSup) out.suppliersCreated++;
          await tx.update(s.ledgers).set({ supplierId: sup.id }).where(eq(s.ledgers.id, led.id));
        }
      }
    }
  });
  return out;
}
