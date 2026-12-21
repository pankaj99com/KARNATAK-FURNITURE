CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bom_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_type_id" text NOT NULL,
	"material_id" text NOT NULL,
	"basis" text NOT NULL,
	"quantity" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "counters" (
	"key" text PRIMARY KEY NOT NULL,
	"value" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"amount_paise" bigint DEFAULT 0 NOT NULL,
	"type" text NOT NULL,
	"mode" text NOT NULL,
	"gateway_fee_paise" bigint DEFAULT 0 NOT NULL,
	"date" date NOT NULL,
	"ref" text
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"mobile" text NOT NULL,
	"email" text,
	"address" text,
	"state_code" text,
	"gstin" text,
	"source" text DEFAULT 'walk-in' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "enquiries" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"product_type_id" text,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"lost_reason" text,
	"next_action_at" date,
	"owner_id" integer,
	"last_action_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"category" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"amount_paise" bigint DEFAULT 0 NOT NULL,
	"gst_paise" bigint DEFAULT 0 NOT NULL,
	"mode" text NOT NULL,
	"receipt_ref" text,
	"created_by" integer
);
--> statement-breakpoint
CREATE TABLE "fixed_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"cost_paise" bigint DEFAULT 0 NOT NULL,
	"salvage_paise" bigint DEFAULT 0 NOT NULL,
	"useful_life_months" integer NOT NULL,
	"purchase_date" date NOT NULL,
	"disposed_date" date
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" serial PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"fy" text NOT NULL,
	"seq" integer NOT NULL,
	"order_id" integer NOT NULL,
	"place_of_supply" text,
	"hsn_code" text,
	"taxable_paise" bigint DEFAULT 0 NOT NULL,
	"cgst_paise" bigint DEFAULT 0 NOT NULL,
	"sgst_paise" bigint DEFAULT 0 NOT NULL,
	"igst_paise" bigint DEFAULT 0 NOT NULL,
	"total_paise" bigint DEFAULT 0 NOT NULL,
	"date" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "labour_stages" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"rate_paise" bigint DEFAULT 0 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "login_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"success" boolean NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "material_purchases" (
	"id" serial PRIMARY KEY NOT NULL,
	"material_id" text NOT NULL,
	"supplier_id" integer,
	"quantity" double precision NOT NULL,
	"unit_cost_paise" bigint DEFAULT 0 NOT NULL,
	"taxable_paise" bigint DEFAULT 0 NOT NULL,
	"gst_paise" bigint DEFAULT 0 NOT NULL,
	"total_paise" bigint DEFAULT 0 NOT NULL,
	"date" date NOT NULL,
	"due_date" date,
	"invoice_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "materials" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"kind" text DEFAULT 'board' NOT NULL,
	"avg_cost_paise" bigint DEFAULT 0 NOT NULL,
	"wastage_percent" double precision DEFAULT 0 NOT NULL,
	"reorder_level" double precision DEFAULT 0 NOT NULL,
	"gst_rate_percent" double precision DEFAULT 18 NOT NULL,
	"note" text,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"kind" text DEFAULT 'custom' NOT NULL,
	"customer_id" integer,
	"quote_id" integer,
	"source_order_id" integer,
	"product_type_id" text NOT NULL,
	"material_id" text NOT NULL,
	"width" double precision NOT NULL,
	"height" double precision NOT NULL,
	"sides" integer DEFAULT 1 NOT NULL,
	"qty" integer DEFAULT 1 NOT NULL,
	"raw_sq_ft" double precision NOT NULL,
	"charged_sq_ft" double precision NOT NULL,
	"subtotal_paise" bigint DEFAULT 0 NOT NULL,
	"gst_paise" bigint DEFAULT 0 NOT NULL,
	"grand_total_paise" bigint DEFAULT 0 NOT NULL,
	"cost_snapshot" jsonb,
	"notes" text DEFAULT '' NOT NULL,
	"due_date" date,
	"current_stage" text,
	"status" text DEFAULT 'open' NOT NULL,
	"ready_at" timestamp with time zone,
	"dispatched_at" timestamp with time zone,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "overhead_rates" (
	"month" text PRIMARY KEY NOT NULL,
	"overheads_paise" bigint DEFAULT 0 NOT NULL,
	"sq_ft_delivered" double precision DEFAULT 0 NOT NULL,
	"rate_paise" bigint DEFAULT 0 NOT NULL,
	"source" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_by" integer
);
--> statement-breakpoint
CREATE TABLE "product_types" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"size_rule" text NOT NULL,
	"complexity" double precision DEFAULT 1 NOT NULL,
	"min_sq_ft" double precision DEFAULT 0 NOT NULL,
	"lead_time_weeks" text DEFAULT '' NOT NULL,
	"hsn_code" text DEFAULT '' NOT NULL,
	"stages" jsonb NOT NULL,
	"show_on_store" boolean DEFAULT true NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "production_stages" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"stage_id" text NOT NULL,
	"worker_id" integer,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"sq_ft_completed" double precision,
	"rate_paise_snapshot" bigint DEFAULT 0 NOT NULL,
	"earned_paise" bigint DEFAULT 0 NOT NULL,
	"rework_of" integer,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"enquiry_id" integer,
	"customer_id" integer NOT NULL,
	"product_type_id" text NOT NULL,
	"material_id" text NOT NULL,
	"width" double precision NOT NULL,
	"height" double precision NOT NULL,
	"sides" integer DEFAULT 1 NOT NULL,
	"qty" integer DEFAULT 1 NOT NULL,
	"finish_note" text DEFAULT '' NOT NULL,
	"raw_sq_ft" double precision NOT NULL,
	"charged_sq_ft" double precision NOT NULL,
	"discount_percent" double precision DEFAULT 0 NOT NULL,
	"approval_status" text DEFAULT 'none' NOT NULL,
	"approved_by" integer,
	"breakdown" jsonb NOT NULL,
	"subtotal_paise" bigint DEFAULT 0 NOT NULL,
	"gst_paise" bigint DEFAULT 0 NOT NULL,
	"grand_total_paise" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"valid_until" date NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ready_stock" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"name" text NOT NULL,
	"material_id" text NOT NULL,
	"product_type_id" text NOT NULL,
	"sq_ft" double precision NOT NULL,
	"actual_cost_paise" bigint DEFAULT 0 NOT NULL,
	"final_price_paise" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'in_stock' NOT NULL,
	"sale_order_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sold_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "salary_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"staff_id" integer NOT NULL,
	"month" text NOT NULL,
	"amount_paise" bigint DEFAULT 0 NOT NULL,
	"date" date NOT NULL,
	"mode" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"skill_level" text NOT NULL,
	"monthly_salary_paise" bigint DEFAULT 0 NOT NULL,
	"join_date" date NOT NULL,
	"leave_date" date,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" serial PRIMARY KEY NOT NULL,
	"material_id" text NOT NULL,
	"type" text NOT NULL,
	"quantity" double precision NOT NULL,
	"unit_cost_paise" bigint DEFAULT 0 NOT NULL,
	"value_paise" bigint DEFAULT 0 NOT NULL,
	"order_id" integer,
	"purchase_id" integer,
	"date" date NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "supplier_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"purchase_id" integer NOT NULL,
	"amount_paise" bigint DEFAULT 0 NOT NULL,
	"mode" text NOT NULL,
	"date" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"mobile" text,
	"gstin" text
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text NOT NULL,
	"stage_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"worker_id" integer,
	"active" boolean DEFAULT true NOT NULL,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "worker_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"worker_id" integer NOT NULL,
	"amount_paise" bigint DEFAULT 0 NOT NULL,
	"type" text NOT NULL,
	"date" date NOT NULL,
	"mode" text NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "workers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"mobile" text,
	"primary_stage_id" text,
	"skill_level" text DEFAULT 'skilled' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"join_date" date
);
--> statement-breakpoint
CREATE INDEX "audit_at" ON "audit_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "expenses_date" ON "expenses" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_number" ON "invoices" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_order" ON "invoices" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "login_attempts_email_at" ON "login_attempts" USING btree ("email","at");--> statement-breakpoint
CREATE INDEX "orders_status" ON "orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "production_stages_order" ON "production_stages" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "production_stages_worker" ON "production_stages" USING btree ("worker_id");--> statement-breakpoint
CREATE INDEX "stock_movements_material" ON "stock_movements" USING btree ("material_id");--> statement-breakpoint
CREATE INDEX "stock_movements_order" ON "stock_movements" USING btree ("order_id");