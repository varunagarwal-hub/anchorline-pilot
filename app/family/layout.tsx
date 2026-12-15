import { FamilySwitcher } from "@/components/family/switcher";
import { Shell } from "@/components/shell/shell";
import { getFamilies } from "@/lib/ui-queries";
/** The switcher lives in the layout, so it keeps its place while the page below it changes. */
export default async function L({ children }: { children: React.ReactNode }) {
  return <Shell role="family"><div className="mx-auto max-w-6xl"><FamilySwitcher families={await getFamilies()} />
    <p className="mb-5 mt-1 text-[13px] text-mute">Family amounts are illustrative (the brief doesn&apos;t give them). They total $100,000, issued as units of $100 on 14 Dec 2026.</p>{children}</div></Shell>;
}
