import { describe, expect, it } from "vitest";
import { can, canMoveStage } from "@/lib/permissions";

describe("P1–P3 permissions", () => {
  it("P1 workers cannot manage pay or see finance; only their own ledger", () => {
    expect(can("worker", "workers.manage")).toBe(false);
    expect(can("worker", "finance.manage")).toBe(false);
    expect(can("worker", "workers.ownLedger")).toBe(true);
  });

  it("P2 supervisors move jobs only in their stages; workers only their own jobs", () => {
    const supervisor = { role: "supervisor" as const, stageIds: ["polishing"], workerId: null };
    expect(canMoveStage(supervisor, { stageId: "polishing", workerId: 7 })).toBe(true);
    expect(canMoveStage(supervisor, { stageId: "structure", workerId: 7 })).toBe(false);
    const worker = { role: "worker" as const, stageIds: [], workerId: 7 };
    expect(canMoveStage(worker, { stageId: "structure", workerId: 7 })).toBe(true);
    expect(canMoveStage(worker, { stageId: "structure", workerId: 8 })).toBe(false);
    expect(canMoveStage({ role: "sales", stageIds: [], workerId: null }, { stageId: "structure", workerId: 7 })).toBe(false);
  });

  it("P3 sales sees prices but never costs, and cannot approve discounts", () => {
    expect(can("sales", "price.view")).toBe(true);
    expect(can("sales", "costs.view")).toBe(false);
    expect(can("sales", "discount.approve")).toBe(false);
    expect(can("store", "materials.manage")).toBe(true);
    expect(can("store", "sales.manage")).toBe(false);
  });
});
