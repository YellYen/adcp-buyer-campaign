import type { SellerAgentClient } from "./adcpClient.js";
import type { BriefParser } from "./briefParser.js";
import type { CampaignSummary, OrchestratorEvent } from "./types.js";

export interface RunCampaignOptions {
  brief: string;
  /** A sample creative asset to sync against the winning package. */
  creative: { url: string; width: number; height: number };
  onEvent?: (event: OrchestratorEvent) => void;
}

/**
 * Drives one end-to-end campaign: parse brief -> discover products -> rank ->
 * create media buy -> sync creative -> fetch delivery -> summarize.
 * Emits an `OrchestratorEvent` after each step so a UI can render a live timeline.
 */
export async function runCampaign(
  deps: { seller: SellerAgentClient; briefParser: BriefParser },
  options: RunCampaignOptions,
): Promise<CampaignSummary> {
  const emit = options.onEvent ?? (() => {});

  const intent = await deps.briefParser.parse(options.brief);
  emit({ type: "brief_parsed", intent });

  const products = await deps.seller.getProducts(options.brief);
  emit({ type: "products_discovered", products });
  if (products.length === 0) {
    throw new Error("No products returned by the seller for this brief.");
  }

  const ranked = await deps.briefParser.rankProducts(intent, products);
  if (ranked.length === 0) {
    throw new Error("Product ranking failed to match any discovered products.");
  }
  const top = ranked[0];
  emit({ type: "product_selected", ranked: top });

  const { mediaBuyId, packageId } = await deps.seller.createMediaBuy({
    product: top.product,
    budgetUsd: intent.budgetUsd,
    startDate: intent.startDate,
    endDate: intent.endDate,
  });
  emit({ type: "media_buy_created", mediaBuyId });

  await deps.seller.syncCreatives(packageId, top.product, options.creative);
  emit({ type: "creative_synced" });

  const delivery = await deps.seller.getMediaBuyDelivery(mediaBuyId);
  emit({ type: "delivery_fetched", ...delivery });

  const summary: CampaignSummary = {
    intent,
    selectedProduct: top.product,
    rationale: top.rationale,
    mediaBuyId,
    creativeSynced: true,
    delivery,
  };
  emit({ type: "summary", summary });
  return summary;
}
