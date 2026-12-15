import { ProgressLimit } from "@/components/ui";
import type { getRisk } from "@/lib/ui-queries";
type R = Awaited<ReturnType<typeof getRisk>>;
export const RiskLimits = ({ r, className }: { r: R; className?: string }) => <div className={className ?? "space-y-5"}>
  <ProgressLimit label="Largest position" value={r.largest} limit={r.cap} />
  <ProgressLimit label="Cash kept back" value={r.cash} limit={r.minCash} floor />
  <ProgressLimit label="Loss today" value={r.loss} limit={r.breaker} digits={2} note="At the limit, buying stops for the day." />
  <ProgressLimit label="Orders this hour" value={r.orders} limit={r.brake} unit="" digits={0} />
  <ProgressLimit label="Longest hold" value={r.held} limit={r.maxHold} unit=" days" digits={0} />
</div>;
