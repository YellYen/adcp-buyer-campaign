import { createSingleAgentClient, type SingleAgentClient } from "@adcp/sdk";
import type { AccountReference, Product } from "@adcp/sdk";

export interface SellerAgentConfig {
  /** Base URL of the AdCP sales agent's MCP endpoint, e.g. http://localhost:8000/mcp/ */
  agentUri: string;
  /** Optional bearer token if the seller requires auth (the local reference seller does not, by default). */
  authToken?: string;
  /** Account handle to buy under. Check the seller's `list_accounts` task for a valid sandbox id. */
  accountId: string;
  /** Domain hosting /.well-known/brand.json for the advertiser brand this campaign runs under. */
  brandDomain: string;
}

/** Thin, typed wrapper around the seller-facing subset of `@adcp/sdk`'s SingleAgentClient. */
export class SellerAgentClient {
  private readonly client: SingleAgentClient;
  private readonly account: AccountReference;
  private readonly brandDomain: string;

  constructor(config: SellerAgentConfig) {
    this.client = createSingleAgentClient(
      {
        id: "seller",
        name: "Local Sales Agent",
        agent_uri: config.agentUri,
        protocol: "mcp",
        auth_token: config.authToken,
      },
      {
        // The local reference seller reports a patch version (e.g. "3.1.1")
        // that isn't in this SDK release's bundled schema cache. With
        // validation left on, both the request- and response-side schema
        // lookups throw "AdCP schema data for version ... not found" instead
        // of just warning ('warn' mode only guards the *response* path
        // against a failed schema lookup — the request path re-throws).
        // Response/request *shape* still gets checked by our own code
        // (missing fields surface as thrown errors below); we only skip the
        // SDK's own JSON-Schema conformance pass, which is about spec
        // conformance, not correctness for this app.
        validation: { requests: "off", responses: "off" },
      },
    );
    this.account = { account_id: config.accountId };
    this.brandDomain = config.brandDomain;
  }

  async getProducts(brief: string): Promise<Product[]> {
    const result = await this.client.getProducts({
      buying_mode: "brief",
      brief,
      account: this.account,
    });
    if (result.status !== "completed") {
      throw new Error(`get_products did not complete: ${result.status}`);
    }
    return result.data.products ?? [];
  }

  /** Creates the media buy and returns both the seller's media buy id and its first package id (needed to assign creatives). */
  async createMediaBuy(params: {
    product: Product;
    budgetUsd: number;
    startDate: string;
    endDate: string;
  }): Promise<{ mediaBuyId: string; packageId: string }> {
    const pricingOptionId = params.product.pricing_options[0]?.pricing_option_id;
    if (!pricingOptionId) {
      throw new Error(`Product ${params.product.product_id} has no pricing options`);
    }

    // Guard against the LLM producing "today" (or an otherwise past/imminent
    // date) as startDate: `new Date("YYYY-MM-DD")` parses as UTC midnight,
    // which this seller rejects as "in the past" for any request landing
    // later that same day. Clamp to at least an hour from now rather than
    // trusting the parsed brief date verbatim.
    const minStart = new Date(Date.now() + 60 * 60 * 1000);
    const startTime = new Date(Math.max(new Date(params.startDate).getTime(), minStart.getTime()));
    const parsedEnd = new Date(params.endDate);
    const endTime = parsedEnd > startTime ? parsedEnd : new Date(startTime.getTime() + 28 * 24 * 60 * 60 * 1000);

    const result = await this.client.createMediaBuy({
      account: this.account,
      brand: { domain: this.brandDomain },
      packages: [
        {
          product_id: params.product.product_id,
          pricing_option_id: pricingOptionId,
          budget: params.budgetUsd,
        },
      ],
      start_time: startTime.toISOString(),
      end_time: endTime.toISOString(),
    });

    // This seller reports `status: "submitted"` at the protocol level even
    // though its mock adapter has already fully resolved the buy — the
    // completed-shaped payload (media_buy_id, packages) is already present
    // on `result.data`. Use it directly when available; only fall back to
    // polling `waitForCompletion` for a genuinely async seller.
    let data = result.status === "completed" || result.status === "submitted" ? result.data : undefined;
    if (!(data && "media_buy_id" in data) && result.status === "submitted" && result.submitted) {
      const finalResult = await result.submitted.waitForCompletion();
      if (finalResult.status !== "completed") {
        throw new Error(`create_media_buy did not complete: ${finalResult.status}`);
      }
      data = finalResult.data;
    }
    if (!data) {
      const detail = "error" in result ? result.error : JSON.stringify(("adcpError" in result && result.adcpError) || {});
      throw new Error(`create_media_buy did not complete: ${result.status} — ${detail}`);
    }
    if (!("media_buy_id" in data)) {
      throw new Error(`create_media_buy did not return a confirmed buy: ${JSON.stringify(data)}`);
    }
    const packageId = data.packages[0]?.package_id;
    if (!packageId) {
      throw new Error("create_media_buy response did not include a package id");
    }
    return { mediaBuyId: data.media_buy_id, packageId };
  }

  /**
   * `format_id` and the asset slot key ("primary") must match one of the target
   * product's `format_ids` and that format's declared asset schema — there's no
   * universal default. `assignments` is a legacy `{ creative_id: [package_id] }`
   * map, not the newer array-of-objects shape, because that's what this seller's
   * `sync_creatives` implementation actually accepts (see seller/README.md).
   *
   * The SDK's client-side request validator unconditionally enforces the
   * current spec's array-shaped `assignments` (independent of the
   * `validation.requests` setting passed to `createSingleAgentClient`), so a
   * legacy-shaped call fails before it's ever sent. `skipAccountValidation`
   * is an internal flag (used by the SDK's own storyboard/compliance runner)
   * that skips that zod pass without touching auth or idempotency-key
   * injection — the least invasive way to hand this seller the shape it
   * actually implements.
   */
  async syncCreatives(
    packageId: string,
    product: Product,
    creative: { url: string; width: number; height: number },
  ): Promise<void> {
    const rawFormatId = product.format_ids?.[0];
    if (!rawFormatId) {
      throw new Error(`Product ${product.product_id} has no format_ids`);
    }
    // Drop any explicit-null optional fields the seller echoed back on the
    // discovered product (e.g. width/height/duration_ms) — present because
    // this Python seller serializes unset Pydantic fields as JSON `null`
    // rather than omitting them, which the SDK's zod schema rejects (it
    // expects them omitted, not null).
    const formatId = { agent_url: rawFormatId.agent_url, id: rawFormatId.id };

    const creativeId = `creative-${Date.now()}`;
    const result = await this.client.syncCreatives(
      {
        account: this.account,
        creatives: [
          {
            creative_id: creativeId,
            name: "Campaign Copilot sample creative",
            format_id: formatId,
            assets: {
              primary: {
                asset_type: "video",
                url: creative.url,
                width: creative.width,
                height: creative.height,
              },
            },
          },
        ],
        assignments: { [creativeId]: [packageId] },
      } as unknown as Parameters<SingleAgentClient["syncCreatives"]>[0],
      undefined,
      { skipAccountValidation: true } as Parameters<SingleAgentClient["syncCreatives"]>[2],
    );

    if (result.status !== "completed") {
      throw new Error(`sync_creatives did not complete: ${result.status}`);
    }
    if ("errors" in result.data) {
      throw new Error(`sync_creatives rejected: ${JSON.stringify(result.data.errors)}`);
    }
  }

  async getMediaBuyDelivery(mediaBuyId: string): Promise<{ impressions: number; spendUsd: number }> {
    const result = await this.client.getMediaBuyDelivery({
      account: this.account,
      media_buy_ids: [mediaBuyId],
    });

    if (result.status !== "completed") {
      throw new Error(`get_media_buy_delivery did not complete: ${result.status}`);
    }
    const totals = result.data.aggregated_totals;
    return {
      impressions: totals?.impressions ?? 0,
      spendUsd: totals?.spend ?? 0,
    };
  }
}
