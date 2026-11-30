import { shortFY } from "./time";

export type DocKind = "invoice" | "quote" | "order" | "receipt" | "job" | "delivery" | "purchase" | "transfer" | "ticket" | "exchange";

const TAG: Record<Exclude<DocKind, "invoice">, string> = {
  quote: "Q",
  order: "SO",
  receipt: "RC",
  job: "JC",
  delivery: "DL",
  purchase: "PO",
  transfer: "TR",
  ticket: "SR",
  exchange: "EX",
};

export const counterKey = (kind: DocKind, branchCode: string, dateStr: string) => `${kind}:${branchCode}:${shortFY(dateStr)}`;

/**
 * Invoice numbers: PREFIX/YY-YY/NNNNN (≤ 16 characters, unique per financial year, CGST Rule 46(b)).
 * Other documents: PREFIX-TAG/YY-YY/NNNN.
 */
export function formatDocNumber(kind: DocKind, prefix: string, dateStr: string, n: number): string {
  const fy = shortFY(dateStr);
  if (kind === "invoice") return `${prefix.slice(0, 4)}/${fy}/${String(n).padStart(5, "0")}`;
  return `${prefix}-${TAG[kind]}/${fy}/${String(n).padStart(4, "0")}`;
}

export const revisionLabel = (number: string, rev: number) => (rev > 1 ? `${number}-R${rev}` : number);
