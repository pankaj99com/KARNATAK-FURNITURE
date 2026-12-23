import type { Role } from "./permissions";
import { can } from "./permissions";

/** Kanban boards on /admin/boards and who may see each. */
export const BOARDS = [
  { id: "sales", label: "Sales pipeline", allowed: (r: Role) => can(r, "sales.manage") },
  { id: "orders", label: "Orders", allowed: (r: Role) => can(r, "orders.view") },
  { id: "collections", label: "Collections", allowed: (r: Role) => can(r, "accounts.view") },
  { id: "payables", label: "Supplier payments", allowed: (r: Role) => can(r, "accounts.view") },
  { id: "bills", label: "Bills", allowed: (r: Role) => can(r, "billing.sale") || can(r, "billing.purchase") },
  { id: "stock", label: "Stock", allowed: (r: Role) => can(r, "items.manage") || can(r, "materials.manage") },
] as const;

export type BoardId = (typeof BOARDS)[number]["id"];

export const boardsFor = (r: Role) => BOARDS.filter((b) => b.allowed(r));
