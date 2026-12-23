import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** Money columns hold integer paise. */
const money = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "accounts", "cashier", "sales", "store", "supervisor", "worker"] }).notNull(),
  stageIds: jsonb("stage_ids").$type<string[]>().notNull().default([]),
  workerId: integer("worker_id"),
  active: boolean("active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  sessionVersion: integer("session_version").notNull().default(1),
  createdAt: created(),
});

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    success: boolean("success").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("login_attempts_email_at").on(t.email, t.at)],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const priceRules = pgTable("price_rules", {
  id: serial("id").primaryKey(),
  key: text("key").notNull(),
  value: jsonb("value").notNull(),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
  changedBy: integer("changed_by"),
});

export const counters = pgTable("counters", {
  key: text("key").primaryKey(),
  value: integer("value").notNull().default(0),
});

export const labourStages = pgTable("labour_stages", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ratePaise: money("rate_paise"),
  sort: integer("sort").notNull().default(0),
});

export const materials = pgTable("materials", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  unit: text("unit").notNull(),
  kind: text("kind", { enum: ["board", "hardware", "consumable"] }).notNull().default("board"),
  avgCostPaise: money("avg_cost_paise"),
  wastagePercent: doublePrecision("wastage_percent").notNull().default(0),
  reorderLevel: doublePrecision("reorder_level").notNull().default(0),
  gstRatePercent: doublePrecision("gst_rate_percent").notNull().default(18),
  note: text("note"),
  active: boolean("active").notNull().default(true),
});

export const productTypes = pgTable("product_types", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  sizeRule: text("size_rule").notNull(),
  complexity: doublePrecision("complexity").notNull().default(1),
  minSqFt: doublePrecision("min_sq_ft").notNull().default(0),
  leadTimeWeeks: text("lead_time_weeks").notNull().default(""),
  hsnCode: text("hsn_code").notNull().default(""),
  stages: jsonb("stages").$type<string[]>().notNull(),
  showOnStore: boolean("show_on_store").notNull().default(true),
  description: text("description").notNull().default(""),
  active: boolean("active").notNull().default(true),
});

export const bomLines = pgTable("bom_lines", {
  id: serial("id").primaryKey(),
  productTypeId: text("product_type_id").notNull(),
  materialId: text("material_id").notNull(),
  basis: text("basis", { enum: ["perSqFt", "perItem"] }).notNull(),
  quantity: doublePrecision("quantity").notNull(),
});

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  mobile: text("mobile").notNull(),
  email: text("email"),
  address: text("address"),
  stateCode: text("state_code"),
  gstin: text("gstin"),
  source: text("source").notNull().default("walk-in"),
  createdBy: integer("created_by"),
  createdAt: created(),
});

export const enquiries = pgTable("enquiries", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id").notNull(),
  productTypeId: text("product_type_id"),
  notes: text("notes").notNull().default(""),
  status: text("status", { enum: ["new", "contacted", "quoted", "converted", "lost"] }).notNull().default("new"),
  lostReason: text("lost_reason"),
  nextActionAt: date("next_action_at"),
  ownerId: integer("owner_id"),
  lastActionAt: timestamp("last_action_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: created(),
});

export const quotes = pgTable("quotes", {
  id: serial("id").primaryKey(),
  code: text("code").notNull(),
  version: integer("version").notNull().default(1),
  enquiryId: integer("enquiry_id"),
  customerId: integer("customer_id").notNull(),
  productTypeId: text("product_type_id").notNull(),
  materialId: text("material_id").notNull(),
  width: doublePrecision("width").notNull(),
  height: doublePrecision("height").notNull(),
  sides: integer("sides").notNull().default(1),
  qty: integer("qty").notNull().default(1),
  finishNote: text("finish_note").notNull().default(""),
  rawSqFt: doublePrecision("raw_sq_ft").notNull(),
  chargedSqFt: doublePrecision("charged_sq_ft").notNull(),
  discountPercent: doublePrecision("discount_percent").notNull().default(0),
  approvalStatus: text("approval_status", { enum: ["none", "pending", "approved"] }).notNull().default("none"),
  approvedBy: integer("approved_by"),
  breakdown: jsonb("breakdown").notNull(),
  subtotalPaise: money("subtotal_paise"),
  gstPaise: money("gst_paise"),
  grandTotalPaise: money("grand_total_paise"),
  status: text("status", { enum: ["draft", "sent", "accepted", "rejected", "expired", "superseded"] }).notNull().default("draft"),
  validUntil: date("valid_until").notNull(),
  createdBy: integer("created_by"),
  createdAt: created(),
});

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    kind: text("kind", { enum: ["custom", "stock", "store", "readySale"] }).notNull().default("custom"),
    customerId: integer("customer_id"),
    quoteId: integer("quote_id"),
    sourceOrderId: integer("source_order_id"),
    productTypeId: text("product_type_id").notNull(),
    materialId: text("material_id").notNull(),
    width: doublePrecision("width").notNull(),
    height: doublePrecision("height").notNull(),
    sides: integer("sides").notNull().default(1),
    qty: integer("qty").notNull().default(1),
    rawSqFt: doublePrecision("raw_sq_ft").notNull(),
    chargedSqFt: doublePrecision("charged_sq_ft").notNull(),
    subtotalPaise: money("subtotal_paise"),
    gstPaise: money("gst_paise"),
    grandTotalPaise: money("grand_total_paise"),
    costSnapshot: jsonb("cost_snapshot"),
    notes: text("notes").notNull().default(""),
    dueDate: date("due_date"),
    currentStage: text("current_stage"),
    status: text("status", { enum: ["open", "in_production", "ready", "dispatched", "cancelled"] }).notNull().default("open"),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    createdBy: integer("created_by"),
    createdAt: created(),
  },
  (t) => [index("orders_status").on(t.status)],
);

export const productionStages = pgTable(
  "production_stages",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull(),
    stageId: text("stage_id").notNull(),
    workerId: integer("worker_id"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    sqFtCompleted: doublePrecision("sq_ft_completed"),
    ratePaiseSnapshot: money("rate_paise_snapshot"),
    earnedPaise: money("earned_paise"),
    reworkOf: integer("rework_of"),
    note: text("note"),
  },
  (t) => [index("production_stages_order").on(t.orderId), index("production_stages_worker").on(t.workerId)],
);

export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  mobile: text("mobile"),
  gstin: text("gstin"),
});

export const materialPurchases = pgTable("material_purchases", {
  id: serial("id").primaryKey(),
  materialId: text("material_id").notNull(),
  supplierId: integer("supplier_id"),
  quantity: doublePrecision("quantity").notNull(),
  unitCostPaise: money("unit_cost_paise"),
  taxablePaise: money("taxable_paise"),
  gstPaise: money("gst_paise"),
  totalPaise: money("total_paise"),
  date: date("date").notNull(),
  dueDate: date("due_date"),
  invoiceRef: text("invoice_ref"),
  createdAt: created(),
});

export const supplierPayments = pgTable("supplier_payments", {
  id: serial("id").primaryKey(),
  purchaseId: integer("purchase_id").notNull(),
  amountPaise: money("amount_paise"),
  mode: text("mode").notNull(),
  date: date("date").notNull(),
});

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: serial("id").primaryKey(),
    materialId: text("material_id").notNull(),
    type: text("type", { enum: ["opening", "purchase", "issued", "returned", "wastage", "adjustment"] }).notNull(),
    quantity: doublePrecision("quantity").notNull(),
    unitCostPaise: money("unit_cost_paise"),
    valuePaise: money("value_paise"),
    orderId: integer("order_id"),
    purchaseId: integer("purchase_id"),
    billId: integer("bill_id"),
    date: date("date").notNull(),
    note: text("note"),
  },
  (t) => [index("stock_movements_material").on(t.materialId), index("stock_movements_order").on(t.orderId)],
);

export const workers = pgTable("workers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  mobile: text("mobile"),
  primaryStageId: text("primary_stage_id"),
  skillLevel: text("skill_level", { enum: ["unskilled", "semiSkilled", "skilled"] }).notNull().default("skilled"),
  active: boolean("active").notNull().default(true),
  joinDate: date("join_date"),
});

export const workerPayments = pgTable("worker_payments", {
  id: serial("id").primaryKey(),
  workerId: integer("worker_id").notNull(),
  amountPaise: money("amount_paise"),
  type: text("type", { enum: ["payment", "advance"] }).notNull(),
  date: date("date").notNull(),
  mode: text("mode").notNull(),
  note: text("note"),
});

export const staff = pgTable("staff", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  skillLevel: text("skill_level", { enum: ["unskilled", "semiSkilled", "skilled"] }).notNull(),
  monthlySalaryPaise: money("monthly_salary_paise"),
  joinDate: date("join_date").notNull(),
  leaveDate: date("leave_date"),
  active: boolean("active").notNull().default(true),
});

export const salaryPayments = pgTable("salary_payments", {
  id: serial("id").primaryKey(),
  staffId: integer("staff_id").notNull(),
  month: text("month").notNull(),
  amountPaise: money("amount_paise"),
  date: date("date").notNull(),
  mode: text("mode").notNull(),
});

export const fixedAssets = pgTable("fixed_assets", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  costPaise: money("cost_paise"),
  salvagePaise: money("salvage_paise"),
  usefulLifeMonths: integer("useful_life_months").notNull(),
  purchaseDate: date("purchase_date").notNull(),
  disposedDate: date("disposed_date"),
});

export const expenses = pgTable(
  "expenses",
  {
    id: serial("id").primaryKey(),
    date: date("date").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull().default(""),
    amountPaise: money("amount_paise"),
    gstPaise: money("gst_paise"),
    mode: text("mode").notNull(),
    receiptRef: text("receipt_ref"),
    createdBy: integer("created_by"),
  },
  (t) => [index("expenses_date").on(t.date)],
);

export const customerPayments = pgTable("customer_payments", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull(),
  amountPaise: money("amount_paise"),
  type: text("type", { enum: ["advance", "balance", "refund"] }).notNull(),
  mode: text("mode").notNull(),
  gatewayFeePaise: money("gateway_fee_paise"),
  date: date("date").notNull(),
  ref: text("ref"),
});

export const overheadRates = pgTable("overhead_rates", {
  month: text("month").primaryKey(),
  overheadsPaise: money("overheads_paise"),
  sqFtDelivered: doublePrecision("sq_ft_delivered").notNull().default(0),
  ratePaise: money("rate_paise"),
  source: text("source", { enum: ["allocated", "default"] }).notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const readyStock = pgTable("ready_stock", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull(),
  name: text("name").notNull(),
  materialId: text("material_id").notNull(),
  productTypeId: text("product_type_id").notNull(),
  sqFt: doublePrecision("sq_ft").notNull(),
  actualCostPaise: money("actual_cost_paise"),
  finalPricePaise: money("final_price_paise"),
  status: text("status", { enum: ["in_stock", "published", "reserved", "sold"] }).notNull().default("in_stock"),
  saleOrderId: integer("sale_order_id"),
  createdAt: created(),
  soldAt: timestamp("sold_at", { withTimezone: true }),
});

export const invoices = pgTable(
  "invoices",
  {
    id: serial("id").primaryKey(),
    number: text("number").notNull(),
    fy: text("fy").notNull(),
    seq: integer("seq").notNull(),
    orderId: integer("order_id").notNull(),
    placeOfSupply: text("place_of_supply"),
    hsnCode: text("hsn_code"),
    taxablePaise: money("taxable_paise"),
    cgstPaise: money("cgst_paise"),
    sgstPaise: money("sgst_paise"),
    igstPaise: money("igst_paise"),
    totalPaise: money("total_paise"),
    date: date("date").notNull(),
  },
  (t) => [uniqueIndex("invoices_number").on(t.number), uniqueIndex("invoices_order").on(t.orderId)],
);

/* ---------- Accounting (Tally-style double entry) ---------- */

export const accountGroups = pgTable("account_groups", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  parentId: integer("parent_id"),
  nature: text("nature", { enum: ["asset", "liability", "income", "expense"] }).notNull(),
  affectsGrossProfit: boolean("affects_gross_profit").notNull().default(false),
  reserved: boolean("reserved").notNull().default(false),
  sort: integer("sort").notNull().default(0),
});

export const ledgers = pgTable(
  "ledgers",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    groupId: integer("group_id").notNull(),
    /** Opening balance in paise: positive = Dr, negative = Cr. */
    openingPaise: bigint("opening_paise", { mode: "number" }).notNull().default(0),
    mailingName: text("mailing_name"),
    address: text("address"),
    state: text("state"),
    stateCode: text("state_code"),
    pincode: text("pincode"),
    gstin: text("gstin"),
    gstRegType: text("gst_reg_type"),
    mobile: text("mobile"),
    email: text("email"),
    gstDutyHead: text("gst_duty_head"),
    taxRatePercent: doublePrecision("tax_rate_percent"),
    billwise: boolean("billwise").notNull().default(false),
    creditDays: integer("credit_days"),
    customerId: integer("customer_id"),
    supplierId: integer("supplier_id"),
    workerId: integer("worker_id"),
    /** Key of a ledger the app posts to automatically (cash, bank, sales, …). */
    system: text("system"),
    tallyGuid: text("tally_guid"),
    active: boolean("active").notNull().default(true),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("ledgers_name").on(t.name),
    uniqueIndex("ledgers_system").on(t.system),
    index("ledgers_group").on(t.groupId),
    index("ledgers_customer").on(t.customerId),
    index("ledgers_supplier").on(t.supplierId),
  ],
);

export const VOUCHER_TYPES = ["sales", "purchase", "receipt", "payment", "contra", "journal", "credit_note", "debit_note"] as const;
export type VoucherType = (typeof VOUCHER_TYPES)[number];

export const vouchers = pgTable(
  "vouchers",
  {
    id: serial("id").primaryKey(),
    type: text("type", { enum: VOUCHER_TYPES }).notNull(),
    number: text("number").notNull(),
    date: date("date").notNull(),
    narration: text("narration").notNull().default(""),
    partyLedgerId: integer("party_ledger_id"),
    amountPaise: money("amount_paise"),
    /** What created the voucher (bill, customer_payment, expense, …). Null = entered by hand. */
    sourceType: text("source_type"),
    sourceId: text("source_id"),
    createdBy: integer("created_by"),
    createdAt: created(),
  },
  (t) => [index("vouchers_date").on(t.date), uniqueIndex("vouchers_source").on(t.sourceType, t.sourceId), uniqueIndex("vouchers_number").on(t.type, t.number)],
);

export const voucherEntries = pgTable(
  "voucher_entries",
  {
    id: serial("id").primaryKey(),
    voucherId: integer("voucher_id").notNull(),
    ledgerId: integer("ledger_id").notNull(),
    drPaise: money("dr_paise"),
    crPaise: money("cr_paise"),
    billRef: text("bill_ref"),
  },
  (t) => [index("voucher_entries_voucher").on(t.voucherId), index("voucher_entries_ledger").on(t.ledgerId)],
);

/* ---------- Trading items & counter billing ---------- */

export const items = pgTable("items", {
  id: serial("id").primaryKey(),
  sku: text("sku").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull().default("General"),
  unit: text("unit").notNull().default("pcs"),
  hsnCode: text("hsn_code").notNull().default(""),
  gstRatePercent: doublePrecision("gst_rate_percent").notNull().default(18),
  /** Selling rate before GST. */
  salePricePaise: money("sale_price_paise"),
  purchasePricePaise: money("purchase_price_paise"),
  avgCostPaise: money("avg_cost_paise"),
  reorderLevel: doublePrecision("reorder_level").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

export const itemMovements = pgTable(
  "item_movements",
  {
    id: serial("id").primaryKey(),
    itemId: integer("item_id").notNull(),
    type: text("type", { enum: ["opening", "purchase", "sale", "sale_return", "purchase_return", "adjustment"] }).notNull(),
    quantity: doublePrecision("quantity").notNull(),
    unitCostPaise: money("unit_cost_paise"),
    valuePaise: money("value_paise"),
    billId: integer("bill_id"),
    date: date("date").notNull(),
    note: text("note"),
  },
  (t) => [index("item_movements_item").on(t.itemId), index("item_movements_bill").on(t.billId)],
);

export const BILL_KINDS = ["sale", "purchase", "sale_return", "purchase_return"] as const;
export type BillKind = (typeof BILL_KINDS)[number];

export const bills = pgTable(
  "bills",
  {
    id: serial("id").primaryKey(),
    kind: text("kind", { enum: BILL_KINDS }).notNull(),
    number: text("number").notNull(),
    fy: text("fy").notNull(),
    seq: integer("seq").notNull(),
    date: date("date").notNull(),
    ledgerId: integer("ledger_id").notNull(),
    customerId: integer("customer_id"),
    supplierId: integer("supplier_id"),
    partyName: text("party_name").notNull(),
    partyMobile: text("party_mobile"),
    partyAddress: text("party_address"),
    partyGstin: text("party_gstin"),
    placeOfSupply: text("place_of_supply").notNull(),
    interState: boolean("inter_state").notNull().default(false),
    ratesIncludeGst: boolean("rates_include_gst").notNull().default(false),
    grossPaise: money("gross_paise"),
    discountPaise: money("discount_paise"),
    taxablePaise: money("taxable_paise"),
    cgstPaise: money("cgst_paise"),
    sgstPaise: money("sgst_paise"),
    igstPaise: money("igst_paise"),
    roundOffPaise: bigint("round_off_paise", { mode: "number" }).notNull().default(0),
    totalPaise: money("total_paise"),
    refNumber: text("ref_number"),
    againstBillId: integer("against_bill_id"),
    dueDate: date("due_date"),
    notes: text("notes").notNull().default(""),
    status: text("status", { enum: ["active", "cancelled"] }).notNull().default("active"),
    createdBy: integer("created_by"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("bills_kind_number").on(t.kind, t.number), index("bills_date").on(t.date), index("bills_ledger").on(t.ledgerId)],
);

export const billLines = pgTable(
  "bill_lines",
  {
    id: serial("id").primaryKey(),
    billId: integer("bill_id").notNull(),
    itemId: integer("item_id"),
    materialId: text("material_id"),
    description: text("description").notNull(),
    hsnCode: text("hsn_code").notNull().default(""),
    unit: text("unit").notNull().default("pcs"),
    quantity: doublePrecision("quantity").notNull(),
    ratePaise: money("rate_paise"),
    discountPercent: doublePrecision("discount_percent").notNull().default(0),
    discountPaise: money("discount_paise"),
    taxablePaise: money("taxable_paise"),
    gstRatePercent: doublePrecision("gst_rate_percent").notNull().default(0),
    cgstPaise: money("cgst_paise"),
    sgstPaise: money("sgst_paise"),
    igstPaise: money("igst_paise"),
    totalPaise: money("total_paise"),
  },
  (t) => [index("bill_lines_bill").on(t.billId)],
);

/** Money received (sales) or paid (purchases) against a bill. */
export const billPayments = pgTable(
  "bill_payments",
  {
    id: serial("id").primaryKey(),
    billId: integer("bill_id").notNull(),
    mode: text("mode").notNull(),
    amountPaise: money("amount_paise"),
    date: date("date").notNull(),
    ref: text("ref"),
    createdBy: integer("created_by"),
  },
  (t) => [index("bill_payments_bill").on(t.billId)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_at").on(t.at)],
);
