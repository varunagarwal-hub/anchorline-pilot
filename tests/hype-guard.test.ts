import { expect, it } from "vitest";
import { HYPE_CAP, hypeGuard } from "../lib/sizing";

it.each([
  ["Why Orlin Devices Stock Is Soaring Today"], ["Hampton Rail Reportedly Exploring A Sale, Sources Say"], ["XPeng Reportedly Considering Spin-off of AI Chip Business"],
  ["Goldman Sachs in Talks for $17 Billion Debt Financing for Anthropic"], ["Acme shares are surging: here's why"], ["Acme rumored to draw takeover interest"],
])("lowers a rumour or recap: %s", (h) => { const g = hypeGuard(0.85, h); expect(g.confidence).toBe(HYPE_CAP); expect(g.note).toMatch(/lowered from 0.85/); });
it("reads anonymous sourcing in the body", () => expect(hypeGuard(0.9, "Norfield To Buy Hampton Rail", "The deal could be signed this week, according to people familiar with the matter.").confidence).toBe(HYPE_CAP));
it.each([
  ["Orlin Devices Q3 EPS $1.42 Beats $1.18 Estimate"], ["Hampton Rail Agrees To Be Acquired By Norfield Partners For $48 Per Share"], ["Stride Defense Wins $1.3B Five-Year US Navy Radar Contract"],
  ["Acme shares surge after FDA approves its first drug"], ["Exploration firm Acme signs $400M drilling contract"],
])("leaves firm news alone: %s", (h) => expect(hypeGuard(0.9, h, "The company may update its outlook. Results could differ.")).toEqual({ confidence: 0.9, note: null }));
it("never raises confidence", () => expect(hypeGuard(0.2, "Acme reportedly in talks")).toEqual({ confidence: 0.2, note: null }));
