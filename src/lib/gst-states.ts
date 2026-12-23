/** GST state codes (first two digits of a GSTIN). */
export const GST_STATES: Record<string, string> = {
  "01": "Jammu & Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra & Nagar Haveli and Daman & Diu",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman & Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const BY_NAME = new Map(Object.entries(GST_STATES).map(([code, name]) => [norm(name), code]));
BY_NAME.set(norm("Orissa"), "21");
BY_NAME.set(norm("Pondicherry"), "34");
BY_NAME.set(norm("Jammu and Kashmir"), "01");
BY_NAME.set(norm("Andaman and Nicobar Islands"), "35");
BY_NAME.set(norm("Dadra and Nagar Haveli"), "26");
BY_NAME.set(norm("Daman and Diu"), "26");

/** State code from a GSTIN, else from the state name, else null. */
export function stateCodeOf(state?: string | null, gstin?: string | null): string | null {
  if (gstin && /^\d{2}[A-Z0-9]{13}$/i.test(gstin.trim())) return gstin.trim().slice(0, 2);
  if (!state) return null;
  return BY_NAME.get(norm(state)) ?? null;
}

export const isValidGstin = (g: string) => /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/i.test(g.trim());

export const stateOptions = () => Object.entries(GST_STATES).map(([value, name]) => ({ value, label: `${value} – ${name}` }));
