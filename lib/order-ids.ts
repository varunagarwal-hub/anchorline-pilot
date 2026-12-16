import type { EventType } from "./rules";
/** Order names a person can read at the broker: AL-{first 8 of the trade id}-{stock}-{news type}-{E entry, X exit, T trim, P protection}. A number is added when a step repeats. */
const CODE: Record<EventType, string> = { earnings_beat: "EARN", earnings_miss: "MISS", guidance_raise: "GUID", guidance_cut: "GCUT", mna_target: "MNAT", mna_acquirer: "MNAA", fda_approval: "FDA", fda_rejection: "FDAR", major_contract_win: "CONT", contract_loss: "CLOS", analyst_upgrade: "UPGR", analyst_downgrade: "DOWN", buyback_dividend_increase: "BUYB", equity_offering_dilution: "OFFR", exec_departure: "EXEC", legal_regulatory_negative: "LEGN", legal_regulatory_positive: "LEGP", product_launch: "PROD", partnership: "PART", nonbinding_agreement: "NBND", macro: "MACR", other: "OTHR" };
export type OrderKind = "entry" | "exit" | "trim" | "protect";
const LETTER: Record<OrderKind, string> = { entry: "E", exit: "X", trim: "T", protect: "P" }, KIND = Object.fromEntries(Object.entries(LETTER).map(([k, v]) => [v, k as OrderKind])), OLD: Record<string, OrderKind> = { entry: "entry", exit: "exit", trim: "trim", oco: "protect" };
type Ref = { id: string; symbol: string; eventType: string };
export const clientOrderId = (t: Ref, kind: OrderKind, n = 1) => `AL-${t.id.slice(0, 8).toUpperCase()}-${t.symbol}-${CODE[t.eventType as EventType] ?? "OTHR"}-${LETTER[kind]}${n > 1 ? n : ""}`;
/** Trades opened before this format keep their first order's old name: <trade id>-entry. */
export const entryOrderId = (t: Ref & { rationaleJson: Record<string, any> }) => (t.rationaleJson.entry_client_order_id as string | undefined) ?? `${t.id}-entry`;
export function kindOf(id: string): OrderKind | null {
  const now = id.match(/^AL-[0-9A-F]{8}-.+-([EXTP])\d*$/)?.[1];
  return now ? KIND[now] : OLD[id.match(/^[0-9a-f-]{36}-(entry|exit|trim|oco)(?:-\d+)?$/)?.[1] ?? ""] ?? null;
}
export const belongsTo = (id: string, t: Ref) => id.startsWith(`${t.id}-`) || id.startsWith(`AL-${t.id.slice(0, 8).toUpperCase()}-`);
/** The same test in Postgres: orders we decided on, leaving out protective ones. */
export const DECIDED_RE = "^AL-[0-9A-F]{8}-.+-[EXT][0-9]*$|^[0-9a-f-]{36}-(entry|exit|trim)(-[0-9]+)?$";
