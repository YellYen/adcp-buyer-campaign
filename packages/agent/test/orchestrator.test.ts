import { describe, expect, it, vi } from "vitest";
import { runCampaign } from "../src/orchestrator.js";
import type { OrchestratorEvent, RankedProduct } from "../src/types.js";
import type { SellerAgentClient } from "../src/adcpClient.js";
import type { BriefParser } from "../src/briefParser.js";

const sampleProduct = {
  product_id: "ctv_sports",
  name: "CTV Sports Package",
  pricing_options: [{ pricing_option_id: "cpm_default", pricing_model: "cpm", currency: "USD" }],
} as any;

const sampleCreative = { url: "https://example.com/creative.mp4", width: 1920, height: 1080 };

function makeDeps() {
  const seller: Partial<SellerAgentClient> = {
    getProducts: vi.fn().mockResolvedValue([sampleProduct]),
    createMediaBuy: vi.fn().mockResolvedValue({ mediaBuyId: "mb_123", packageId: "pkg_123" }),
    syncCreatives: vi.fn().mockResolvedValue(undefined),
    getMediaBuyDelivery: vi.fn().mockResolvedValue({ impressions: 10000, spendUsd: 500 }),
  };

  const ranked: RankedProduct = {
    product: sampleProduct,
    rank: 1,
    rationale: "Best match for sports audience on CTV.",
  };

  const briefParser: Partial<BriefParser> = {
    parse: vi.fn().mockResolvedValue({
      brief: "Run a $5,000 CTV campaign targeting sports fans in August",
      budgetUsd: 5000,
      startDate: "2026-08-01",
      endDate: "2026-08-31",
      audience: "sports fans",
      formats: ["video"],
    }),
    rankProducts: vi.fn().mockResolvedValue([ranked]),
  };

  return {
    seller: seller as SellerAgentClient,
    briefParser: briefParser as BriefParser,
  };
}

describe("runCampaign", () => {
  it("drives the full discover -> buy -> sync -> summarize flow", async () => {
    const deps = makeDeps();
    const events: OrchestratorEvent[] = [];

    const summary = await runCampaign(deps, {
      brief: "Run a $5,000 CTV campaign targeting sports fans in August",
      creative: sampleCreative,
      onEvent: (event) => events.push(event),
    });

    expect(deps.seller.getProducts).toHaveBeenCalledOnce();
    expect(deps.seller.createMediaBuy).toHaveBeenCalledWith(
      expect.objectContaining({ product: sampleProduct, budgetUsd: 5000 }),
    );
    expect(deps.seller.syncCreatives).toHaveBeenCalledWith("pkg_123", sampleProduct, sampleCreative);
    expect(deps.seller.getMediaBuyDelivery).toHaveBeenCalledWith("mb_123");

    expect(summary.mediaBuyId).toBe("mb_123");
    expect(summary.selectedProduct.product_id).toBe("ctv_sports");
    expect(summary.delivery).toEqual({ impressions: 10000, spendUsd: 500 });

    expect(events.map((e) => e.type)).toEqual([
      "brief_parsed",
      "products_discovered",
      "product_selected",
      "media_buy_created",
      "creative_synced",
      "delivery_fetched",
      "summary",
    ]);
  });

  it("throws if the seller returns no products", async () => {
    const deps = makeDeps();
    (deps.seller.getProducts as any).mockResolvedValue([]);

    await expect(
      runCampaign(deps, { brief: "anything", creative: sampleCreative }),
    ).rejects.toThrow(/No products returned/);
  });
});
