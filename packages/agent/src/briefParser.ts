import Anthropic from "@anthropic-ai/sdk";
import type { CampaignIntent, RankedProduct } from "./types.js";
import type { Product } from "@adcp/sdk";

const MODEL = "claude-sonnet-5";

function extractJson(text: string): unknown {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`LLM response did not contain JSON: ${text}`);
  return JSON.parse(match[0]);
}

export class BriefParser {
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  /** Turn a free-text campaign brief into structured intent the orchestrator can act on. */
  async parse(brief: string, today: Date = new Date()): Promise<CampaignIntent> {
    const response = await this.client.messages.create({
      model: MODEL,
      max_tokens: 512,
      system:
        "You extract structured advertising-campaign intent from a free-text brief. " +
        "Respond with ONLY a JSON object matching: " +
        '{"budgetUsd": number, "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD", ' +
        '"audience": string, "formats": string[]}. ' +
        `Today's date is ${today.toISOString().slice(0, 10)}. ` +
        "If the brief omits a field, make a reasonable assumption (e.g. a 4-week flight starting next week). " +
        "startDate must always be at least one day after today's date — never today or earlier, " +
        "even if the brief says 'today', 'now', or 'immediately' (treat those as 'starting tomorrow').",
      messages: [{ role: "user", content: brief }],
    });

    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("\n");

    const parsed = extractJson(text) as Omit<CampaignIntent, "brief">;
    return { brief, ...parsed };
  }

  /** Rank discovered products against the campaign intent, with a short rationale each. */
  async rankProducts(intent: CampaignIntent, products: Product[]): Promise<RankedProduct[]> {
    if (products.length === 0) return [];

    const response = await this.client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      system:
        "You are ranking advertising inventory products against a campaign brief. " +
        "Respond with ONLY a JSON array, best match first: " +
        '[{"product_id": string, "rationale": string}]. ' +
        "Keep each rationale to one sentence.",
      messages: [
        {
          role: "user",
          content: JSON.stringify({ intent, products }),
        },
      ],
    });

    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("\n");

    const arrayMatch = text.match(/\[[\s\S]*\]/);
    if (!arrayMatch) throw new Error(`LLM ranking response did not contain a JSON array: ${text}`);
    const ranking = JSON.parse(arrayMatch[0]) as Array<{ product_id: string; rationale: string }>;

    const byId = new Map(products.map((p) => [p.product_id, p]));
    return ranking
      .map((entry, index) => {
        const product = byId.get(entry.product_id);
        if (!product) return null;
        return { product, rank: index + 1, rationale: entry.rationale };
      })
      .filter((r): r is RankedProduct => r !== null);
  }
}
