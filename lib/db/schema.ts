import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, jsonb, boolean, integer, bigserial, doublePrecision, uuid, index, uniqueIndex } from "drizzle-orm/pg-core";

const ts = (n: string) => timestamp(n, { withTimezone: true, mode: "date" });
const id = () => bigserial("id", { mode: "number" }).primaryKey();
const num = doublePrecision;

export const newsItems = pgTable("news_items", {
  id: id(), source: text("source").notNull(), sourceSubtype: text("source_subtype"),
  url: text("url").notNull().unique(), headline: text("headline").notNull(), snippet: text("snippet").notNull().default(""),
  symbols: text("symbols").array().notNull().default(sql`'{}'::text[]`),
  publishedAt: ts("published_at").notNull(), fetchedAt: ts("fetched_at").notNull().defaultNow(),
  contentHash: text("content_hash").notNull(), clusterId: integer("cluster_id"),
  status: text("status").$type<"pending" | "classified" | "skipped" | "failed" | "queued_retry">().notNull().default("pending"),
  skipReason: text("skip_reason"),
}, (t) => [index("news_status_idx").on(t.status), index("news_pub_idx").on(t.publishedAt), index("news_hash_idx").on(t.contentHash)]);

export const newsClusters = pgTable("news_clusters", {
  id: id(), primarySymbol: text("primary_symbol").notNull(), eventKey: text("event_key").notNull(),
  firstSeenAt: ts("first_seen_at").notNull(), itemIds: integer("item_ids").array().notNull(),
  status: text("status").$type<"pending" | "classified" | "skipped" | "failed" | "queued_retry">().notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
}, (t) => [index("cluster_status_idx").on(t.status), index("cluster_sym_idx").on(t.primarySymbol, t.firstSeenAt)]);

export const signals = pgTable("signals", {
  id: id(), clusterId: integer("cluster_id").notNull().unique(), symbol: text("symbol").notNull(),
  source: text("source").notNull(), eventType: text("event_type").notNull(),
  direction: text("direction").$type<"bullish" | "bearish" | "neutral">().notNull(),
  magnitude: integer("magnitude").notNull(), llmConfidence: num("llm_confidence").notNull(),
  evidenceQuote: text("evidence_quote").notNull(), evidenceUrl: text("evidence_url").notNull(), whyItMovesPrice: text("why_it_moves_price").notNull().default(""),
  notEnoughEvidence: boolean("not_enough_evidence").notNull(), publishedAt: ts("published_at").notNull(),
  pricedInMovePct: num("priced_in_move_pct"), score: num("score"), scoreBreakdown: jsonb("score_breakdown").$type<Record<string, unknown>>(),
  decision: text("decision").$type<"pending" | "traded" | "rejected">().notNull().default("pending"), rejectReason: text("reject_reason"),
  promptVersion: text("prompt_version").notNull(), model: text("model").notNull(), provider: text("provider").notNull(), traceId: text("trace_id"),
  createdAt: ts("created_at").notNull().defaultNow(), decidedAt: ts("decided_at"),
}, (t) => [index("signal_decision_idx").on(t.decision), index("signal_symbol_idx").on(t.symbol, t.createdAt)]);

export type TradeStatus = "pending_entry" | "open" | "closing" | "closed" | "cancelled" | "entry_failed";
export type ExitReason = "take_profit" | "stop_loss" | "time_limit" | "news_reversal" | "rule_change" | "final_day_flatten" | "trim" | "manual_kill";
export type JudgeVerdict = { pass: boolean; specific_event: boolean; quote_supports_direction: boolean; reason_matches_event: boolean; /** added on 16 Dec */ event_type_correct?: boolean; reasoning: string; model: string; judgedAt: string; /** the verdict this one replaced */ earlier?: { pass: boolean; judgedAt: string } };

export const trades = pgTable("trades", {
  id: uuid("id").primaryKey(), symbol: text("symbol").notNull(), companyName: text("company_name"), sector: text("sector"),
  signalId: integer("signal_id").notNull(), clusterId: integer("cluster_id").notNull().unique(),
  source: text("source").notNull(), eventType: text("event_type").notNull(), newsUrl: text("news_url").notNull(), evidenceQuote: text("evidence_quote").notNull(),
  status: text("status").$type<TradeStatus>().notNull().default("pending_entry"),
  entryOrderId: text("entry_order_id"), entryTime: ts("entry_time"), entryPrice: num("entry_price"),
  qty: integer("qty").notNull(), remainingQty: integer("remaining_qty").notNull(), notional: num("notional").notNull(), targetWeightPct: num("target_weight_pct").notNull(),
  stopPrice: num("stop_price").notNull(), takeProfitPrice: num("take_profit_price").notNull(),
  plannedExitAt: ts("planned_exit_at").notNull(), plannedExitBy: ts("planned_exit_by").notNull(),
  exitRequested: text("exit_requested").$type<ExitReason>(),
  exitTime: ts("exit_time"), exitPrice: num("exit_price"), exitReason: text("exit_reason").$type<ExitReason>(),
  pnlUsd: num("pnl_usd"), pnlPct: num("pnl_pct"), spyReturnPct: num("spy_return_pct_same_window"), excessReturnPct: num("excess_return_pct"),
  outcome: text("outcome").$type<"win" | "loss">(), rationaleText: text("rationale_text").notNull(), rationaleJson: jsonb("rationale_json").$type<Record<string, any>>().notNull(),
  rulesVersionId: integer("rules_version_id").notNull(), judgeVerdict: jsonb("judge_verdict").$type<JudgeVerdict>(), humanAgrees: boolean("human_agrees"),
  learnedAt: ts("learned_at"), createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("trade_status_idx").on(t.status),
  // DB-level guard: never two live trades in one symbol
  uniqueIndex("one_live_trade_per_symbol").on(t.symbol).where(sql`status in ('pending_entry','open','closing')`)]);

export const orders = pgTable("orders", {
  id: text("id").primaryKey(), clientOrderId: text("client_order_id").notNull().unique(), tradeId: uuid("trade_id"), symbol: text("symbol").notNull(),
  side: text("side").notNull(), type: text("type").notNull(), qty: num("qty").notNull(), filledQty: num("filled_qty").notNull().default(0), status: text("status").notNull(),
  filledAvgPrice: num("filled_avg_price"), submittedAt: ts("submitted_at"), filledAt: ts("filled_at"), raw: jsonb("raw"),
}, (t) => [index("order_trade_idx").on(t.tradeId)]);

export const rulesVersions = pgTable("rules_versions", {
  id: id(), effectiveFrom: ts("effective_from").notNull(), createdBy: text("created_by").notNull(),
  patch: jsonb("patch").$type<Record<string, unknown>>().notNull(), params: jsonb("params").$type<Record<string, unknown>>().notNull(),
  diffSummary: text("diff_summary").notNull(), freeTextConstraint: text("free_text_constraint"),
  sourceEmailId: integer("source_email_id").unique(), createdAt: ts("created_at").notNull().defaultNow(),
});

export const emailsIn = pgTable("emails_in", {
  id: id(), messageId: text("message_id").notNull().unique(), fromAddr: text("from_addr").notNull(), toAddr: text("to_addr"), subject: text("subject").notNull(),
  receivedAt: ts("received_at").notNull(), bodyExcerpt: text("body_excerpt").notNull(), authResults: jsonb("auth_results").$type<Record<string, any>>().notNull(),
  isAuthorized: boolean("is_authorized").notNull(), classification: text("classification"), parsedChange: jsonb("parsed_change"),
  actionTaken: text("action_taken"), replyEmailId: integer("reply_email_id"), processedAt: ts("processed_at"),
});

export const emailsOut = pgTable("emails_out", {
  id: id(), dedupeKey: text("dedupe_key").notNull().unique(), type: text("type").$type<"daily_report" | "rule_ack" | "reply" | "alert">().notNull(),
  toAddr: text("to_addr").notNull(), subject: text("subject").notNull(), bodyHtml: text("body_html").notNull(), bodyText: text("body_text").notNull(),
  sentAt: ts("sent_at"), messageId: text("message_id"), status: text("status").$type<"sending" | "sent" | "failed">().notNull(), error: text("error"),
  factsJson: jsonb("facts_json"), createdAt: ts("created_at").notNull().defaultNow(),
});

export const sourceStats = pgTable("source_stats", {
  key: text("key").primaryKey(), alpha: num("alpha").notNull(), beta: num("beta").notNull(), nTrades: integer("n_trades").notNull().default(0),
  wins: integer("wins").notNull().default(0), losses: integer("losses").notNull().default(0), weight: num("weight").notNull(), updatedAt: ts("updated_at").notNull().defaultNow(),
});
export const sourceStatsHistory = pgTable("source_stats_history", {
  id: id(), key: text("key").notNull(), weight: num("weight").notNull(), alpha: num("alpha").notNull(), beta: num("beta").notNull(), tradeId: uuid("trade_id"), at: ts("at").notNull().defaultNow(),
}, (t) => [uniqueIndex("stats_once_per_trade").on(t.key, t.tradeId)]);

export const llmCalls = pgTable("llm_calls", {
  id: id(), purpose: text("purpose").notNull(), provider: text("provider").notNull(), model: text("model").notNull(), promptVersion: text("prompt_version").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0), outputTokens: integer("output_tokens").notNull().default(0), latencyMs: integer("latency_ms").notNull().default(0),
  costUsdNotional: num("cost_usd_notional").notNull().default(0), cacheHit: boolean("cache_hit").notNull().default(false), attempts: integer("attempts").notNull().default(1), rateLimited: integer("rate_limited").notNull().default(0),
  status: text("status").notNull(), error: text("error"), traceId: text("trace_id"), createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("llm_created_idx").on(t.createdAt)]);
export const llmCache = pgTable("llm_cache", { key: text("key").primaryKey(), output: jsonb("output").notNull(), provider: text("provider").notNull(), model: text("model").notNull(), createdAt: ts("created_at").notNull().defaultNow() });

export const jobRuns = pgTable("job_runs", {
  id: id(), job: text("job").notNull(), startedAt: ts("started_at").notNull().defaultNow(), finishedAt: ts("finished_at"),
  status: text("status").$type<"running" | "ok" | "error" | "skipped">().notNull(), stats: jsonb("stats").$type<Record<string, unknown>>(), error: text("error"),
}, (t) => [index("job_idx").on(t.job, t.startedAt)]);

export const equitySnapshots = pgTable("equity_snapshots", {
  at: ts("at").primaryKey(), equity: num("equity").notNull(), cash: num("cash").notNull(), longMarketValue: num("long_market_value").notNull(),
  spyPrice: num("spy_price"), dayPl: num("day_pl").notNull(), navPerUnit: num("nav_per_unit").notNull(),
});
export const families = pgTable("families", { id: id(), slug: text("slug").notNull().unique(), displayName: text("display_name").notNull(), units: num("units").notNull(), contributionUsd: num("contribution_usd").notNull(), joinedAt: ts("joined_at").notNull() });
export const systemState = pgTable("system_state", { key: text("key").primaryKey(), value: jsonb("value").notNull(), updatedAt: ts("updated_at").notNull().defaultNow() });
export const evalRuns = pgTable("eval_runs", { id: id(), suite: text("suite").notNull(), startedAt: ts("started_at").notNull().defaultNow(), totals: jsonb("totals").$type<Record<string, any>>().notNull(), results: jsonb("results").$type<any[]>().notNull(), gitSha: text("git_sha") });
export const assetCache = pgTable("asset_cache", {
  symbol: text("symbol").primaryKey(), name: text("name"), exchange: text("exchange"), tradable: boolean("tradable").notNull(), sector: text("sector"),
  lastPrice: num("last_price"), avgDollarVolume: num("avg_dollar_volume"), updatedAt: ts("updated_at").notNull().defaultNow(),
});
