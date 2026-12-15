import { NextResponse } from "next/server";
import { healthReport } from "@/lib/health";
export const dynamic = "force-dynamic";
/** Public. Names of missing settings only, never values, and no raw error text. */
export async function GET() {
  try {
    const { lastError, ...h } = await healthReport();
    const ok = !h.missingConfiguration.length && !h.jobs.some((j) => j.status === "stale");
    return NextResponse.json({ ok, time: new Date().toISOString(), mode: "paper", ...h, lastError: lastError && { job: lastError.job, at: lastError.at } });
  } catch { return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 }); }
}
