CREATE TABLE "asset_cache" (
	"symbol" text PRIMARY KEY NOT NULL,
	"name" text,
	"exchange" text,
	"tradable" boolean NOT NULL,
	"sector" text,
	"last_price" double precision,
	"avg_dollar_volume" double precision,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "emails_in" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"message_id" text NOT NULL,
	"from_addr" text NOT NULL,
	"to_addr" text,
	"subject" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"body_excerpt" text NOT NULL,
	"auth_results" jsonb NOT NULL,
	"is_authorized" boolean NOT NULL,
	"classification" text,
	"parsed_change" jsonb,
	"action_taken" text,
	"reply_email_id" integer,
	"processed_at" timestamp with time zone,
	CONSTRAINT "emails_in_message_id_unique" UNIQUE("message_id")
);
--> statement-breakpoint
CREATE TABLE "emails_out" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"dedupe_key" text NOT NULL,
	"type" text NOT NULL,
	"to_addr" text NOT NULL,
	"subject" text NOT NULL,
	"body_html" text NOT NULL,
	"body_text" text NOT NULL,
	"sent_at" timestamp with time zone,
	"message_id" text,
	"status" text NOT NULL,
	"error" text,
	"facts_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emails_out_dedupe_key_unique" UNIQUE("dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "equity_snapshots" (
	"at" timestamp with time zone PRIMARY KEY NOT NULL,
	"equity" double precision NOT NULL,
	"cash" double precision NOT NULL,
	"long_market_value" double precision NOT NULL,
	"spy_price" double precision,
	"day_pl" double precision NOT NULL,
	"nav_per_unit" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "eval_runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"suite" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"totals" jsonb NOT NULL,
	"results" jsonb NOT NULL,
	"git_sha" text
);
--> statement-breakpoint
CREATE TABLE "families" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"units" double precision NOT NULL,
	"contribution_usd" double precision NOT NULL,
	"joined_at" timestamp with time zone NOT NULL,
	CONSTRAINT "families_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"job" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"stats" jsonb,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "llm_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"output" jsonb NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"purpose" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"cost_usd_notional" double precision DEFAULT 0 NOT NULL,
	"cache_hit" boolean DEFAULT false NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"rate_limited" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"trace_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "news_clusters" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"primary_symbol" text NOT NULL,
	"event_key" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"item_ids" integer[] NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "news_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"source_subtype" text,
	"url" text NOT NULL,
	"headline" text NOT NULL,
	"snippet" text DEFAULT '' NOT NULL,
	"symbols" text[] DEFAULT '{}'::text[] NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"content_hash" text NOT NULL,
	"cluster_id" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"skip_reason" text,
	CONSTRAINT "news_items_url_unique" UNIQUE("url")
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" text PRIMARY KEY NOT NULL,
	"client_order_id" text NOT NULL,
	"trade_id" uuid,
	"symbol" text NOT NULL,
	"side" text NOT NULL,
	"type" text NOT NULL,
	"qty" double precision NOT NULL,
	"filled_qty" double precision DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"filled_avg_price" double precision,
	"submitted_at" timestamp with time zone,
	"filled_at" timestamp with time zone,
	"raw" jsonb,
	CONSTRAINT "orders_client_order_id_unique" UNIQUE("client_order_id")
);
--> statement-breakpoint
CREATE TABLE "rules_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"created_by" text NOT NULL,
	"patch" jsonb NOT NULL,
	"params" jsonb NOT NULL,
	"diff_summary" text NOT NULL,
	"free_text_constraint" text,
	"source_email_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rules_versions_source_email_id_unique" UNIQUE("source_email_id")
);
--> statement-breakpoint
CREATE TABLE "signals" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"cluster_id" integer NOT NULL,
	"symbol" text NOT NULL,
	"source" text NOT NULL,
	"event_type" text NOT NULL,
	"direction" text NOT NULL,
	"magnitude" integer NOT NULL,
	"llm_confidence" double precision NOT NULL,
	"evidence_quote" text NOT NULL,
	"evidence_url" text NOT NULL,
	"why_it_moves_price" text DEFAULT '' NOT NULL,
	"not_enough_evidence" boolean NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"priced_in_move_pct" double precision,
	"score" double precision,
	"score_breakdown" jsonb,
	"decision" text DEFAULT 'pending' NOT NULL,
	"reject_reason" text,
	"prompt_version" text NOT NULL,
	"model" text NOT NULL,
	"provider" text NOT NULL,
	"trace_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "signals_cluster_id_unique" UNIQUE("cluster_id")
);
--> statement-breakpoint
CREATE TABLE "source_stats" (
	"key" text PRIMARY KEY NOT NULL,
	"alpha" double precision NOT NULL,
	"beta" double precision NOT NULL,
	"n_trades" integer DEFAULT 0 NOT NULL,
	"wins" integer DEFAULT 0 NOT NULL,
	"losses" integer DEFAULT 0 NOT NULL,
	"weight" double precision NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_stats_history" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"weight" double precision NOT NULL,
	"alpha" double precision NOT NULL,
	"beta" double precision NOT NULL,
	"trade_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trades" (
	"id" uuid PRIMARY KEY NOT NULL,
	"symbol" text NOT NULL,
	"company_name" text,
	"sector" text,
	"signal_id" integer NOT NULL,
	"cluster_id" integer NOT NULL,
	"source" text NOT NULL,
	"event_type" text NOT NULL,
	"news_url" text NOT NULL,
	"evidence_quote" text NOT NULL,
	"status" text DEFAULT 'pending_entry' NOT NULL,
	"entry_order_id" text,
	"entry_time" timestamp with time zone,
	"entry_price" double precision,
	"qty" integer NOT NULL,
	"remaining_qty" integer NOT NULL,
	"notional" double precision NOT NULL,
	"target_weight_pct" double precision NOT NULL,
	"stop_price" double precision NOT NULL,
	"take_profit_price" double precision NOT NULL,
	"planned_exit_at" timestamp with time zone NOT NULL,
	"planned_exit_by" timestamp with time zone NOT NULL,
	"exit_requested" text,
	"exit_time" timestamp with time zone,
	"exit_price" double precision,
	"exit_reason" text,
	"pnl_usd" double precision,
	"pnl_pct" double precision,
	"spy_return_pct_same_window" double precision,
	"excess_return_pct" double precision,
	"outcome" text,
	"rationale_text" text NOT NULL,
	"rationale_json" jsonb NOT NULL,
	"rules_version_id" integer NOT NULL,
	"judge_verdict" jsonb,
	"human_agrees" boolean,
	"learned_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trades_cluster_id_unique" UNIQUE("cluster_id")
);
--> statement-breakpoint
CREATE INDEX "job_idx" ON "job_runs" USING btree ("job","started_at");--> statement-breakpoint
CREATE INDEX "llm_created_idx" ON "llm_calls" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "cluster_status_idx" ON "news_clusters" USING btree ("status");--> statement-breakpoint
CREATE INDEX "cluster_sym_idx" ON "news_clusters" USING btree ("primary_symbol","first_seen_at");--> statement-breakpoint
CREATE INDEX "news_status_idx" ON "news_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "news_pub_idx" ON "news_items" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "news_hash_idx" ON "news_items" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "order_trade_idx" ON "orders" USING btree ("trade_id");--> statement-breakpoint
CREATE INDEX "signal_decision_idx" ON "signals" USING btree ("decision");--> statement-breakpoint
CREATE INDEX "signal_symbol_idx" ON "signals" USING btree ("symbol","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stats_once_per_trade" ON "source_stats_history" USING btree ("key","trade_id");--> statement-breakpoint
CREATE INDEX "trade_status_idx" ON "trades" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "one_live_trade_per_symbol" ON "trades" USING btree ("symbol") WHERE status in ('pending_entry','open','closing');