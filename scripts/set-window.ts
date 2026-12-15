/** Changes the run dates without a redeploy. Example: npx tsx scripts/set-window.ts --prod --run-end 2027-01-08   (no date: shows the current ones) */
import "./_env";
const { runWindow, setRunWindow } = await import("../lib/window"), arg = (f: string) => { const i = process.argv.indexOf(f); return i < 0 ? undefined : process.argv[i + 1]; };
const w = await runWindow(), next = { start: arg("--start") ?? w.start, gradedEnd: arg("--graded-end") ?? w.gradedEnd, runEnd: arg("--run-end") ?? w.runEnd };
if (JSON.stringify(w) !== JSON.stringify(next)) await setRunWindow(next);
console.log(await runWindow());
process.exit(0);
