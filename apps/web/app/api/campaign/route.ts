import { BriefParser, SellerAgentClient, runCampaign, type OrchestratorEvent } from "@adcp-copilot/agent";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

function sseLine(event: OrchestratorEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(request: Request) {
  const { brief } = (await request.json()) as { brief?: string };
  if (!brief || typeof brief !== "string") {
    return new Response(JSON.stringify({ error: "Missing 'brief' string in request body" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }

  let seller: SellerAgentClient;
  let briefParser: BriefParser;
  try {
    seller = new SellerAgentClient({
      agentUri: config.adcpSellerUri(),
      authToken: config.adcpAuthToken(),
      accountId: config.adcpAccountId(),
      brandDomain: config.brandDomain(),
    });
    briefParser = new BriefParser(config.anthropicApiKey());
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const onEvent = (event: OrchestratorEvent) => controller.enqueue(encoder.encode(sseLine(event)));

      try {
        await runCampaign(
          { seller, briefParser },
          { brief, creative: config.sampleCreative(), onEvent },
        );
      } catch (error) {
        onEvent({ type: "error", message: error instanceof Error ? error.message : String(error) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  });
}
