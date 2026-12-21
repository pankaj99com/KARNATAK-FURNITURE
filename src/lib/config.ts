import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const skillLevel = z.enum(["unskilled", "semiSkilled", "skilled"]);

export const brandConfigSchema = z.object({
  configVersion: z.number(),
  business: z.object({
    name: z.string().min(1),
    tagline: z.string().default(""),
    legalName: z.string().min(1),
    address: z.string(),
    stateCode: z.string(),
    phone: z.string(),
    email: z.string(),
    gstin: z.string().default(""),
    invoicePrefix: z.string().min(1),
    orderPrefix: z.string().min(1),
    quotePrefix: z.string().min(1),
    financialYearStartMonth: z.number().int().min(1).max(12).default(4),
  }),
  brand: z.object({
    logoPath: z.string(),
    faviconPath: z.string().optional(),
    primaryColor: z.string(),
    darkColor: z.string(),
    accentColor: z.string(),
    fontFamily: z.string(),
  }),
  locale: z.object({
    currency: z.string().length(3),
    currencySymbol: z.string(),
    numberLocale: z.string(),
    timezone: z.string(),
    areaUnit: z.string(),
    areaUnitFactor: z.number().default(1),
  }),
  tax: z.object({
    gstEnabled: z.boolean(),
    gstRatePercent: z.number().min(0).max(100),
    priceIncludesGst: z.boolean(),
    splitIntraState: z.boolean(),
    trackInputCredit: z.boolean(),
  }),
  pricing: z.object({
    method: z.enum(["markupOnCost", "marginOnPrice"]),
    markupPercent: z.number().min(0),
    targetMarginPercent: z.number().min(0).max(95),
    minMarginPercent: z.number().min(0).max(95),
    roundTo: z.number().positive(),
    roundingMode: z.literal("halfUp"),
    defaultOverheadPerSqFt: z.number().min(0),
    overheadMode: z.enum(["previousMonthAllocation", "fixed"]),
    overheadLookbackMonths: z.number().int().min(1).max(12),
    advancePercent: z.number().min(0).max(100),
    advanceBase: z.enum(["grandTotal", "subtotal"]),
    deliveryChargePerKm: z.number().min(0),
    installationChargePerSqFt: z.number().min(0),
    maxDiscountPercent: z.record(z.string(), z.number()),
    quoteValidDays: z.number().int().positive(),
  }),
  materials: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      unit: z.string(),
      costPerUnit: z.number().min(0),
      wastagePercent: z.number().min(0),
      reorderLevel: z.number().min(0).default(0),
      gstRatePercent: z.number().min(0).default(18),
      note: z.string().optional(),
    }),
  ),
  hardwareKits: z.array(
    z.object({ id: z.string(), name: z.string(), costPerItem: z.number().min(0), gstRatePercent: z.number().default(18) }),
  ),
  labourStages: z.array(z.object({ id: z.string(), name: z.string(), ratePerSqFt: z.number().min(0) })),
  productTypes: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      sizeRule: z.string(),
      complexity: z.number().positive(),
      minSqFt: z.number().min(0),
      leadTimeWeeks: z.string(),
      hsnCode: z.string().default(""),
      hardwareKitId: z.string().nullable().default(null),
      stages: z.array(z.string()).min(1),
    }),
  ),
  salaryFloors: z.object({
    state: z.string(),
    zone: z.string(),
    workingDaysPerMonth: z.number().int().positive(),
    unskilledDaily: z.number().min(0),
    semiSkilledDaily: z.number().min(0),
    skilledDaily: z.number().min(0),
  }),
  staffRoles: z.array(z.object({ name: z.string(), skillLevel })),
  fixedAssets: z.array(
    z.object({
      name: z.string(),
      cost: z.number().min(0),
      usefulLifeMonths: z.number().int().positive(),
      salvageValue: z.number().min(0),
      purchaseDate: z.string(),
    }),
  ),
  expenseCategories: z.array(z.string()).min(1),
  paymentModes: z.array(z.string()).min(1),
  alerts: z.object({
    enquiryNoActionHours: z.number().positive(),
    readyStockAgeingDays: z.number().positive(),
    receivableOverdueDays: z.number().positive(),
  }),
  features: z.object({
    onlineStore: z.boolean(),
    readyStockStore: z.boolean(),
    onlinePayments: z.boolean(),
    paymentGateway: z.string(),
    paymentGatewayFeePercent: z.number().min(0),
    whatsappAlerts: z.boolean(),
    smsAlerts: z.boolean(),
  }),
  roles: z.record(z.string(), z.string()),
});

export type BrandConfig = z.infer<typeof brandConfigSchema>;
export type SkillLevel = z.infer<typeof skillLevel>;

let cached: BrandConfig | null = null;

export function brandId(): string {
  const id = process.env.BRAND_ID || "default";
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`BRAND_ID "${id}" must be lowercase letters, digits or dashes`);
  return id;
}

export function loadConfig(): BrandConfig {
  if (cached) return cached;
  const file = path.join(process.cwd(), "brands", brandId(), "brand.config.json");
  if (!fs.existsSync(file)) throw new Error(`Brand config not found: ${file}. Set BRAND_ID to a folder under /brands.`);
  const raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  const parsed = brandConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid brand.config.json for "${brandId()}":\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** Public-safe brand info for UI (no rates). */
export function getBrand() {
  const c = loadConfig();
  const assetBase = `/brands/${brandId()}`;
  return {
    name: c.business.name,
    tagline: c.business.tagline,
    legalName: c.business.legalName,
    address: c.business.address,
    phone: c.business.phone,
    email: c.business.email,
    gstin: c.business.gstin,
    logo: `${assetBase}/${path.basename(c.brand.logoPath)}`,
    favicon: c.brand.faviconPath ? `${assetBase}/${path.basename(c.brand.faviconPath)}` : undefined,
    colors: { primary: c.brand.primaryColor, dark: c.brand.darkColor, accent: c.brand.accentColor },
    fontFamily: c.brand.fontFamily,
    currency: c.locale.currency,
    currencySymbol: c.locale.currencySymbol,
    numberLocale: c.locale.numberLocale,
    timezone: c.locale.timezone,
    areaUnit: c.locale.areaUnit,
    features: c.features,
  };
}
export type Brand = ReturnType<typeof getBrand>;
