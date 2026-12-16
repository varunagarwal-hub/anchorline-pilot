import { revalidatePath } from "next/cache";
import { after, NextResponse } from "next/server";
import { authorised } from "@/lib/auth";
import { errMsg } from "@/lib/util";
import { JOBS, runJob, type JobName } from "@/lib/jobs/runner";
import { resting } from "@/lib/schedule";
import { watchdog } from "@/lib/health";
import { ingest } from "@/lib/jobs/ingest";
import { classify } from "@/lib/jobs/classify";
import { decide, learn, manage, snapshot } from "@/lib/jobs/trade";
import { inbox } from "@/lib/jobs/inbox";
import { report } from "@/lib/jobs/report";

export const maxDuration = 300;
export const dynamic = "force-dynamic";
const fns: Record<JobName, () => Promise<Record<string, unknown>>> = { ingest, classify, decide, manage, inbox, report, snapshot, learn };

async function handler(req: Request, ctx: { params: Promise<{ job: string }> }) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { job } = await ctx.params;
  if (!(JOBS as readonly string[]).includes(job)) return NextResponse.json({ error: "unknown job" }, { status: 404 });
  if (resting(job)) return NextResponse.json({ job, status: "resting" }, { status: 202 });
  const run = async () => { const r = await runJob(job as JobName, fns[job as JobName]); revalidatePath("/", "layout"); /* every page then shows the same account value */ await watchdog().catch((e) => console.error("[watchdog]", errMsg(e))); return r; };
  // cron-job.org hangs up after 30 seconds, so scheduled calls get an instant reply and the work continues.
  if (new URL(req.url).searchParams.get("async") === "1") { after(run); return NextResponse.json({ job, accepted: true }, { status: 202 }); }
  try { const r = await run(); return NextResponse.json(r, { status: r.status === "error" ? 500 : 200 }); }
  catch (e) { return NextResponse.json({ job, status: "error", error: errMsg(e) }, { status: 500 }); }
}
export { handler as GET, handler as POST };
