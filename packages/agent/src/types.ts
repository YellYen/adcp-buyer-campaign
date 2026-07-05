import type { Product } from "@adcp/sdk";

/** Structured intent extracted from a free-text campaign brief. */
export interface CampaignIntent {
  brief: string;
  budgetUsd: number;
  startDate: string; // ISO date
  endDate: string; // ISO date
  audience: string;
  formats: string[];
}

/** A candidate product ranked against the campaign intent. */
export interface RankedProduct {
  product: Product;
  rank: number;
  rationale: string;
}

export interface CampaignSummary {
  intent: CampaignIntent;
  selectedProduct: Product;
  rationale: string;
  mediaBuyId: string;
  creativeSynced: boolean;
  delivery?: {
    impressions: number;
    spendUsd: number;
  };
}

/** Discriminated-union events the orchestrator emits as it runs, for the UI timeline. */
export type OrchestratorEvent =
  | { type: "brief_parsed"; intent: CampaignIntent }
  | { type: "products_discovered"; products: Product[] }
  | { type: "product_selected"; ranked: RankedProduct }
  | { type: "media_buy_created"; mediaBuyId: string }
  | { type: "creative_synced" }
  | { type: "delivery_fetched"; impressions: number; spendUsd: number }
  | { type: "summary"; summary: CampaignSummary }
  | { type: "error"; message: string };
