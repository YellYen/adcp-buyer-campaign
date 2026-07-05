import type { CampaignSummary } from "@adcp-copilot/agent";

export function SummaryCard({ summary }: { summary: CampaignSummary }) {
  return (
    <div style={{ border: "1px solid #2c3350", borderRadius: 12, padding: 20, background: "#11141d" }}>
      <h3 style={{ marginTop: 0 }}>Campaign confirmed</h3>
      <dl style={{ display: "grid", gridTemplateColumns: "160px 1fr", rowGap: 8 }}>
        <dt style={{ opacity: 0.6 }}>Product</dt>
        <dd style={{ margin: 0 }}>{summary.selectedProduct.name}</dd>

        <dt style={{ opacity: 0.6 }}>Why</dt>
        <dd style={{ margin: 0 }}>{summary.rationale}</dd>

        <dt style={{ opacity: 0.6 }}>Budget</dt>
        <dd style={{ margin: 0 }}>${summary.intent.budgetUsd.toLocaleString()}</dd>

        <dt style={{ opacity: 0.6 }}>Flight</dt>
        <dd style={{ margin: 0 }}>
          {summary.intent.startDate} → {summary.intent.endDate}
        </dd>

        <dt style={{ opacity: 0.6 }}>Media buy ID</dt>
        <dd style={{ margin: 0, fontFamily: "monospace" }}>{summary.mediaBuyId}</dd>

        <dt style={{ opacity: 0.6 }}>Creative</dt>
        <dd style={{ margin: 0 }}>{summary.creativeSynced ? "Synced ✓" : "Not synced"}</dd>

        {summary.delivery && (
          <>
            <dt style={{ opacity: 0.6 }}>Delivery (sandbox)</dt>
            <dd style={{ margin: 0 }}>
              {summary.delivery.impressions.toLocaleString()} impressions, ${summary.delivery.spendUsd.toLocaleString()} spent
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}
