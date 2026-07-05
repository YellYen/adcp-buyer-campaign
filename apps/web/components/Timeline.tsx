import type { OrchestratorEvent } from "@adcp-copilot/agent";

const STEP_LABELS: Record<OrchestratorEvent["type"], string> = {
  brief_parsed: "Parsed campaign brief",
  products_discovered: "Discovered inventory from seller",
  product_selected: "Selected best-matching product",
  media_buy_created: "Created media buy",
  creative_synced: "Synced creative asset",
  delivery_fetched: "Fetched delivery report",
  summary: "Campaign summary ready",
  error: "Error",
};

function describe(event: OrchestratorEvent): string {
  switch (event.type) {
    case "brief_parsed":
      return `Budget $${event.intent.budgetUsd.toLocaleString()}, ${event.intent.startDate} → ${event.intent.endDate}, audience: ${event.intent.audience}`;
    case "products_discovered":
      return `${event.products.length} product(s) returned: ${event.products.map((p) => p.name).join(", ")}`;
    case "product_selected":
      return `${event.ranked.product.name} — ${event.ranked.rationale}`;
    case "media_buy_created":
      return `media_buy_id: ${event.mediaBuyId}`;
    case "creative_synced":
      return "Creative attached to the winning package";
    case "delivery_fetched":
      return `${event.impressions.toLocaleString()} impressions, $${event.spendUsd.toLocaleString()} spend (sandbox simulation)`;
    case "summary":
      return "Done";
    case "error":
      return event.message;
  }
}

export function Timeline({ events }: { events: OrchestratorEvent[] }) {
  return (
    <ol style={{ listStyle: "none", padding: 0, margin: "24px 0", display: "flex", flexDirection: "column", gap: 12 }}>
      {events.map((event, i) => (
        <li
          key={i}
          style={{
            display: "flex",
            gap: 12,
            padding: "10px 14px",
            borderRadius: 8,
            background: event.type === "error" ? "#3a1414" : "#151823",
            border: `1px solid ${event.type === "error" ? "#7a2323" : "#242838"}`,
          }}
        >
          <span style={{ opacity: 0.5 }}>{i + 1}</span>
          <div>
            <div style={{ fontWeight: 600 }}>{STEP_LABELS[event.type]}</div>
            <div style={{ fontSize: 13, opacity: 0.8 }}>{describe(event)}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
