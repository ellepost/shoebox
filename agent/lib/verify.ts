import type { Item } from "./store";

export interface Extracted {
  document_type: string;
  issuer?: string | null;
  account_last4?: string | null;
  period_start?: string | null;
  period_end?: string | null;
  document_date?: string | null;
  tax_year_end?: string | null;
  totals?: Record<string, number | null> | null;
  legibility_confidence: number;
  notes?: string | null;
}

export type Verdict =
  | { result: "pass"; summary: string }
  | { result: "mismatch"; field: string; expected: number; actual: number; difference: number; summary: string }
  | { result: "wrong_period"; expected: string; actual: string; summary: string }
  | { result: "wrong_document"; expected: string; actual: string; summary: string }
  | { result: "unreadable"; summary: string };

const TYPE_ALIASES: Record<string, string[]> = {
  bank_statement: ["bank_statement", "bank statement", "statement of account"],
  asset_invoice: ["asset_invoice", "invoice", "bill", "receipt"],
  cra_notice: ["cra_notice", "notice_of_assessment", "notice of assessment", "noa", "cra notice"],
  payroll_summary: ["payroll_summary", "payroll summary", "payroll register", "payroll"],
  gst_hst_return: ["gst_hst_return", "gst/hst return", "gst return", "hst return", "gst34"],
  T4_summary: ["t4_summary", "t4 summary"],
  loan_statement: ["loan_statement", "loan statement"],
  credit_card_statement: ["credit_card_statement", "credit card statement"],
};

const money = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => n.toLocaleString("en-CA", { style: "currency", currency: "CAD" });
const firstTotal = (t: Extracted["totals"], keys: string[]) => {
  for (const k of keys) {
    const v = t?.[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
};

export function typeMatches(itemType: string, docType: string): boolean {
  const d = docType.toLowerCase().replace(/-/g, "_");
  const aliases = TYPE_ALIASES[itemType] ?? [itemType.toLowerCase()];
  return aliases.some((a) => d === a || d.replace(/_/g, " ") === a || d.includes(a));
}

/** Deterministic check of extracted fields against the item's expectations. */
export function verify(item: Item, x: Extracted, minLegibility = 0.6): Verdict {
  const e = item.expected as Record<string, any>;
  if (!x || typeof x.legibility_confidence !== "number" || x.legibility_confidence < minLegibility || x.document_type === "unreadable") {
    return { result: "unreadable", summary: "Couldn't read the document clearly enough to verify it." };
  }
  if (!typeMatches(item.type, x.document_type)) {
    return { result: "wrong_document", expected: item.type, actual: x.document_type, summary: `Expected a ${item.type.replace(/_/g, " ")}, got a ${x.document_type.replace(/_/g, " ")}.` };
  }
  if (e.account_last4 && x.account_last4 && String(x.account_last4) !== String(e.account_last4)) {
    return { result: "wrong_document", expected: `account ending ${e.account_last4}`, actual: `account ending ${x.account_last4}`, summary: `That statement is for account ending ${x.account_last4}; we need the one ending ${e.account_last4}.` };
  }
  if (e.period_end) {
    const got = x.period_end ?? "";
    if (got.slice(0, 7) !== String(e.period_end).slice(0, 7)) {
      return { result: "wrong_period", expected: e.period_end, actual: got || "unknown", summary: `Statement period ends ${got || "unknown"}; we need the one ending ${e.period_end}.` };
    }
  }
  if (e.tax_year_end) {
    const got = x.tax_year_end ?? x.period_end ?? "";
    if (got.slice(0, 4) !== String(e.tax_year_end).slice(0, 4)) {
      return { result: "wrong_period", expected: e.tax_year_end, actual: got || "unknown", summary: `This notice is for the year ending ${got || "unknown"}; we need the one for the year ending ${e.tax_year_end}.` };
    }
  }
  if (e.date_from && e.date_to) {
    const d = x.document_date ?? "";
    if (!d || d < e.date_from || d > e.date_to) {
      return { result: "wrong_period", expected: `${e.date_from} to ${e.date_to}`, actual: d || "unknown", summary: `Document is dated ${d || "unknown"}, outside the fiscal year ${e.date_from} to ${e.date_to}.` };
    }
  }
  const checks: [string, number | undefined, string[]][] = [
    ["closing_balance", e.closing_balance, ["closing_balance", "ending_balance"]],
    ["amount", e.amount, ["subtotal", "pre_tax", "amount_before_tax", "amount"]],
    ["total", e.total, ["total", "net_tax", "gross_wages", "total_wages"]],
  ];
  for (const [field, expected, keys] of checks) {
    if (typeof expected !== "number") continue;
    const actual = firstTotal(x.totals, keys);
    if (actual === null) return { result: "unreadable", summary: `Couldn't find the ${field.replace(/_/g, " ")} on the document.` };
    const diff = money(actual - expected);
    if (Math.abs(diff) > 0.005) {
      return { result: "mismatch", field, expected, actual, difference: diff, summary: `${field.replace(/_/g, " ")} is ${fmt(actual)}; the books say ${fmt(expected)} (difference ${fmt(Math.abs(diff))}).` };
    }
  }
  return { result: "pass", summary: "Matches the books." };
}
