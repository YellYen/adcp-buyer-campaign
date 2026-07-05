"use client";

import { useState } from "react";
import type { CampaignSummary, OrchestratorEvent } from "@adcp-copilot/agent";
import { Timeline } from "@/components/Timeline";
import { SummaryCard } from "@/components/SummaryCard";

const PLACEHOLDER = "Run a $5,000 CTV campaign targeting sports fans in August";

export default function Home() {
  const [brief, setBrief] = useState("");
  const [events, setEvents] = useState<OrchestratorEvent[]>([]);
  const [summary, setSummary] = useState<CampaignSummary | null>(null);
  const [running, setRunning] = useState(false);

  async function submit() {
    setRunning(true);
    setEvents([]);
    setSummary(null);

    const response = await fetch("/api/campaign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ brief: brief.trim() || PLACEHOLDER }),
    });

    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => ({ error: response.statusText }));
      setEvents([{ type: "error", message: body.error ?? "Request failed" }]);
      setRunning(false);
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";
      for (const chunk of chunks) {
        const line = chunk.split("\n").find((l) => l.startsWith("data: "));
        if (!line) continue;
        const event = JSON.parse(line.slice("data: ".length)) as OrchestratorEvent;
        setEvents((prev) => [...prev, event]);
        if (event.type === "summary") setSummary(event.summary);
      }
    }
    setRunning(false);
  }

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "48px 24px" }}>
      <h1 style={{ marginBottom: 4 }}>AdCP Campaign Copilot</h1>
      <p style={{ opacity: 0.7, marginTop: 0 }}>
        Describe a campaign in plain English. The agent discovers inventory, buys media, and syncs a
        creative — all over the Ad Context Protocol against a local sandbox seller.
      </p>

      <textarea
        value={brief}
        onChange={(e) => setBrief(e.target.value)}
        placeholder={PLACEHOLDER}
        rows={3}
        style={{
          width: "100%",
          padding: 12,
          borderRadius: 8,
          border: "1px solid #2c3350",
          background: "#11141d",
          color: "inherit",
          fontSize: 15,
          resize: "vertical",
        }}
      />

      <button
        onClick={submit}
        disabled={running}
        style={{
          marginTop: 12,
          padding: "10px 20px",
          borderRadius: 8,
          border: "none",
          background: running ? "#3a3f55" : "#5865f2",
          color: "white",
          fontWeight: 600,
          cursor: running ? "default" : "pointer",
        }}
      >
        {running ? "Running campaign…" : "Run campaign"}
      </button>

      <Timeline events={events} />
      {summary && <SummaryCard summary={summary} />}
    </main>
  );
}
