CREATE TABLE "account_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"parent_id" integer,
	"nature" text NOT NULL,
	"affects_gross_profit" boolean DEFAULT false NOT NULL,
	"reserved" boolean DEFAULT false NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "account_groups_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "bill_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"bill_id" integer NOT NULL,
	"item_id" integer,
	"material_id" text,
	"description" text NOT NULL,
	"hsn_code" text DEFAULT '' NOT NULL,
	"unit" text DEFAULT 'pcs' NOT NULL,
	"quantity" double precision NOT NULL,
	"rate_paise" bigint DEFAULT 0 NOT NULL,
	"discount_percent" double precision DEFAULT 0 NOT NULL,
	"discount_paise" bigint DEFAULT 0 NOT NULL,
	"taxable_paise" bigint DEFAULT 0 NOT NULL,
	"gst_rate_percent" double precision DEFAULT 0 NOT NULL,
	"cgst_paise" bigint DEFAULT 0 NOT NULL,
	"sgst_paise" bigint DEFAULT 0 NOT NULL,
	"igst_paise" bigint DEFAULT 0 NOT NULL,
	"total_paise" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bill_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"bill_id" integer NOT NULL,
	"mode" text NOT NULL,
	"amount_paise" bigint DEFAULT 0 NOT NULL,
	"date" date NOT NULL,
	"ref" text,
	"created_by" integer
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"number" text NOT NULL,
	"fy" text NOT NULL,
	"seq" integer NOT NULL,
	"date" date NOT NULL,
	"ledger_id" integer NOT NULL,
	"customer_id" integer,
	"supplier_id" integer,
	"party_name" text NOT NULL,
	"party_mobile" text,
	"party_address" text,
	"party_gstin" text,
	"place_of_supply" text NOT NULL,
	"inter_state" boolean DEFAULT false NOT NULL,
	"rates_include_gst" boolean DEFAULT false NOT NULL,
	"gross_paise" bigint DEFAULT 0 NOT NULL,
	"discount_paise" bigint DEFAULT 0 NOT NULL,
	"taxable_paise" bigint DEFAULT 0 NOT NULL,
	"cgst_paise" bigint DEFAULT 0 NOT NULL,
	"sgst_paise" bigint DEFAULT 0 NOT NULL,
	"igst_paise" bigint DEFAULT 0 NOT NULL,
	"round_off_paise" bigint DEFAULT 0 NOT NULL,
	"total_paise" bigint DEFAULT 0 NOT NULL,
	"ref_number" text,
	"against_bill_id" integer,
	"due_date" date,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_movements" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_id" integer NOT NULL,
	"type" text NOT NULL,
	"quantity" double precision NOT NULL,
	"unit_cost_paise" bigint DEFAULT 0 NOT NULL,
	"value_paise" bigint DEFAULT 0 NOT NULL,
	"bill_id" integer,
	"date" date NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" serial PRIMARY KEY NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"category" text DEFAULT 'General' NOT NULL,
	"unit" text DEFAULT 'pcs' NOT NULL,
	"hsn_code" text DEFAULT '' NOT NULL,
	"gst_rate_percent" double precision DEFAULT 18 NOT NULL,
	"sale_price_paise" bigint DEFAULT 0 NOT NULL,
	"purchase_price_paise" bigint DEFAULT 0 NOT NULL,
	"avg_cost_paise" bigint DEFAULT 0 NOT NULL,
	"reorder_level" double precision DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_sku_unique" UNIQUE("sku")
);
--> statement-breakpoint
CREATE TABLE "ledgers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"group_id" integer NOT NULL,
	"opening_paise" bigint DEFAULT 0 NOT NULL,
	"mailing_name" text,
	"address" text,
	"state" text,
	"state_code" text,
	"pincode" text,
	"gstin" text,
	"gst_reg_type" text,
	"mobile" text,
	"email" text,
	"gst_duty_head" text,
	"tax_rate_percent" double precision,
	"billwise" boolean DEFAULT false NOT NULL,
	"credit_days" integer,
	"customer_id" integer,
	"supplier_id" integer,
	"worker_id" integer,
	"system" text,
	"tally_guid" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "voucher_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"voucher_id" integer NOT NULL,
	"ledger_id" integer NOT NULL,
	"dr_paise" bigint DEFAULT 0 NOT NULL,
	"cr_paise" bigint DEFAULT 0 NOT NULL,
	"bill_ref" text
);
--> statement-breakpoint
CREATE TABLE "vouchers" (
	"id" serial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"number" text NOT NULL,
	"date" date NOT NULL,
	"narration" text DEFAULT '' NOT NULL,
	"party_ledger_id" integer,
	"amount_paise" bigint DEFAULT 0 NOT NULL,
	"source_type" text,
	"source_id" text,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "bill_id" integer;--> statement-breakpoint
CREATE INDEX "bill_lines_bill" ON "bill_lines" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "bill_payments_bill" ON "bill_payments" USING btree ("bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bills_kind_number" ON "bills" USING btree ("kind","number");--> statement-breakpoint
CREATE INDEX "bills_date" ON "bills" USING btree ("date");--> statement-breakpoint
CREATE INDEX "bills_ledger" ON "bills" USING btree ("ledger_id");--> statement-breakpoint
CREATE INDEX "item_movements_item" ON "item_movements" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "item_movements_bill" ON "item_movements" USING btree ("bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledgers_name" ON "ledgers" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "ledgers_system" ON "ledgers" USING btree ("system");--> statement-breakpoint
CREATE INDEX "ledgers_group" ON "ledgers" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "ledgers_customer" ON "ledgers" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "ledgers_supplier" ON "ledgers" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "voucher_entries_voucher" ON "voucher_entries" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "voucher_entries_ledger" ON "voucher_entries" USING btree ("ledger_id");--> statement-breakpoint
CREATE INDEX "vouchers_date" ON "vouchers" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "vouchers_source" ON "vouchers" USING btree ("source_type","source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vouchers_number" ON "vouchers" USING btree ("type","number");