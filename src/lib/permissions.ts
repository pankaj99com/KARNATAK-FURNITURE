export type Role = "admin" | "accounts" | "cashier" | "sales" | "store" | "supervisor" | "worker";

export const ROLES: Role[] = ["admin", "accounts", "cashier", "sales", "store", "supervisor", "worker"];

/** Single source of truth for who can do what. Enforced on the server in every page and action. */
export const PERMISSIONS = {
  dashboard: ["admin"],
  "costs.view": ["admin"],
  "sales.manage": ["admin", "sales"],
  "orders.view": ["admin", "sales", "store", "supervisor"],
  "orders.edit": ["admin", "sales"],
  "production.view": ["admin", "sales", "supervisor", "worker"],
  "production.move": ["admin", "supervisor", "worker"],
  "workers.manage": ["admin"],
  "workers.ownLedger": ["worker"],
  "materials.manage": ["admin", "store"],
  "price.view": ["admin", "sales"],
  "price.edit": ["admin"],
  "discount.approve": ["admin"],
  "finance.manage": ["admin", "accounts"],
  "store.manage": ["admin", "sales"],
  "users.manage": ["admin"],
  "invoices.view": ["admin", "accounts", "sales"],
  "billing.sale": ["admin", "accounts", "cashier", "sales"],
  "billing.purchase": ["admin", "accounts", "store"],
  "billing.cancel": ["admin"],
  "items.manage": ["admin", "accounts", "store"],
  "accounts.view": ["admin", "accounts"],
  "accounts.manage": ["admin", "accounts"],
  "accounts.import": ["admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export const can = (role: Role, p: Permission) => (PERMISSIONS[p] as readonly Role[]).includes(role);

/** Production rule: supervisors move jobs only in their stages; workers only their own assigned jobs. */
export function canMoveStage(
  user: { role: Role; stageIds: string[]; workerId: number | null },
  stage: { stageId: string; workerId: number | null },
) {
  if (user.role === "admin") return true;
  if (user.role === "supervisor") return user.stageIds.includes(stage.stageId);
  if (user.role === "worker") return user.workerId != null && stage.workerId === user.workerId;
  return false;
}
