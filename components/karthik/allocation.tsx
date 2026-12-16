import Link from "next/link";
import { Card } from "@/components/ui";
import type { families } from "@/lib/db";
import { pct, usd, when } from "@/lib/format";
type Family = typeof families.$inferSelect;
const H = ["Family", "Contribution", "Units", "Share", "Value now"];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const units = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** The cents are hidden on phones, where they do not fit. The amount is written once. */
const money = (n: number) => { const [d, c] = usd(n).split("."); return <span>{d}<span className="max-sm:hidden">.{c}</span></span>; };

/** Every family's part of the account. Stays a table on phones, so families can be compared. */
export function FamilyAllocation({ list, equity, at, unitPrice }: { list: Family[]; equity: number; at: Date | string | number | null | undefined; unitPrice: number }) {
  const rows = [...list].sort((a, b) => b.units - a.units || a.displayName.localeCompare(b.displayName)), total = sum(rows.map((f) => f.units)), now = equity / total;
  const td = "num border-t border-line py-2.5 pl-2 text-right sm:py-2 sm:pl-4";
  return <Card title="Family allocation" note={`${rows.length} families share one account. One unit is worth ${usd(now)}${at ? ` as of ${when(new Date(at))}` : ""}.`} action={<Link href="/family/iyer" className="btn whitespace-nowrap">Open family view</Link>}>
    <table className="w-full text-xs sm:text-sm"><caption className="sr-only">Contribution, units, share and current value for each family</caption>
      <thead><tr>{H.map((h, i) => <th key={h} scope="col" className={`pb-2.5 text-[11px] font-medium text-mute sm:text-xs ${i ? "pl-2 text-right sm:pl-4" : "text-left"}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((f) => <tr key={f.slug} className="relative hover:bg-hover/40"><th scope="row" className="border-t border-line py-2.5 text-left font-medium sm:py-2"><Link href={`/family/${f.slug}`} className="after:absolute after:inset-0 hover:underline">{f.displayName.replace(" Family", "")}</Link></th>
        <td className={td}>{usd(f.contributionUsd, 0)}</td><td className={td}>{units(f.units)}</td><td className={td}>{pct((f.units / total) * 100)}</td><td className={td}>{money(f.units * now)}</td></tr>)}</tbody>
      <tfoot><tr className="font-semibold [&>*]:border-line-strong"><th scope="row" className="border-t py-3 text-left">Total</th><td className={td}>{usd(sum(rows.map((f) => f.contributionUsd)), 0)}</td><td className={td}>{units(total)}</td><td className={td}>{pct(sum(rows.map((f) => f.units / total)) * 100, 0)}</td><td className={td}>{money(equity)}</td></tr></tfoot></table>
    <div className="mt-4 space-y-1 text-[13px] text-mute"><p>Unit method: units were issued at {usd(unitPrice, 0)} on 14 Dec; family value = units × current value per unit.</p><p>Assumption: the amounts are illustrative, because the brief does not give them.</p></div>
  </Card>;
}
