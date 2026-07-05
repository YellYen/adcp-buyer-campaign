# AdCP Campaign Copilot — Project Overview

This document explains what was built, how it's put together, what the underlying AdCP
protocol actually supports (well beyond what this project uses), and — the two
questions that matter most if you want to go from "demo" to "real" — what a real buyer
needs to transact with a real seller, and what a publisher needs to do to become a
seller in this ecosystem.

---

## 1. What was built

**AdCP Campaign Copilot** is an AI buyer agent: you type a plain-English campaign brief
("Run a $5,000 CTV campaign targeting sports fans in August"), and it autonomously runs
the full media-buying workflow over the [Ad Context Protocol](https://docs.adcontextprotocol.org)
against a real (locally-hosted) seller:

1. **Parse** — an LLM (Claude) turns the free-text brief into structured intent: budget,
   flight dates, audience, formats.
2. **Discover** — calls the seller's `get_products` to fetch matching inventory.
3. **Rank** — a second LLM call scores the returned products against the brief and
   writes a one-line rationale for its pick.
4. **Buy** — calls `create_media_buy` to actually purchase the winning product.
5. **Creative** — calls `sync_creatives` to attach a sample video asset to the new
   package.
6. **Report** — calls `get_media_buy_delivery` to pull simulated delivery numbers.

Every step streams into a live timeline in the UI as it happens, ending in a campaign
summary card. Nothing here is mocked on the AdCP side — it's a real MCP client
(`@adcp/sdk`) talking real AdCP task calls to a real, independently-built seller
(`prebid/salesagent`) running in Docker.

### Why a buyer agent, not a seller

Building the buyer side demonstrates the more interesting half of the "agentic
advertising" pitch: an AI that can reason about a natural-language goal, translate it
into structured commerce actions, and execute a multi-step transaction autonomously.
The seller side is comparatively mechanical (expose inventory, accept an order) — so we
run a free, open-source reference seller instead of building one, and put the effort
into the buyer's reasoning and orchestration.

---

## 2. Architecture

```
adcp-campaign-copilot/
├── seller/                      # not our code — a real third-party AdCP seller
│   ├── salesagent/               #   git clone of prebid/salesagent (gitignored)
│   └── seed_demo_data.py         #   our script: seeds a tenant/account/product into it
├── packages/agent/               # core buyer-agent logic (framework-free TypeScript)
│   └── src/
│       ├── adcpClient.ts          # typed wrapper around @adcp/sdk's SingleAgentClient
│       ├── briefParser.ts         # LLM calls: brief → structured intent, product ranking
│       ├── orchestrator.ts        # the discover → buy → sync → summarize event loop
│       └── types.ts               # CampaignIntent, OrchestratorEvent, CampaignSummary
└── apps/web/                     # Next.js UI
    └── app/
        ├── api/campaign/route.ts  # streams orchestrator events over SSE
        └── page.tsx               # chat-style brief input + live timeline + summary
```

**Data flow for one campaign run:**

```
 Browser                Next.js API route            Orchestrator              AdCP Seller
   │  POST brief              │                            │                        │
   ├─────────────────────────▶│                            │                        │
   │                          │  runCampaign(brief)         │                        │
   │                          ├───────────────────────────▶│                        │
   │                          │                            │  BriefParser.parse()    │
   │                          │                            │  (Claude API)           │
   │                          │                            │                        │
   │                          │                            │  getProducts()  ──────▶│ get_products
   │                          │                            │◀──────────────────────  │
   │                          │                            │  rankProducts()          │
   │                          │                            │  (Claude API)           │
   │                          │                            │                        │
   │                          │                            │  createMediaBuy() ─────▶│ create_media_buy
   │                          │                            │◀──────────────────────  │
   │                          │                            │  syncCreatives()  ─────▶│ sync_creatives
   │                          │◀── SSE: event per step ────┤◀──────────────────────  │
   │◀─────────────────────────┤                            │  getMediaBuyDelivery()─▶│ get_media_buy_delivery
   │  timeline updates live   │                            │◀──────────────────────  │
```

The API route opens a `ReadableStream` and forwards each `OrchestratorEvent` to the
browser as an SSE `data:` line the instant it happens — that's what makes the timeline
feel live rather than a single blocking "please wait."

### Why this required real protocol engineering, not just API calls

The seller (`prebid/salesagent`) is a genuine, independently-evolving open-source
project — not something built to match our client. Getting a real handshake working
surfaced actual version-skew and environment issues along the way (documented in full in
[`seller/README.md`](../seller/README.md) and the root [`README.md`](../README.md)):
request/response shapes that diverge from the current spec types, a Turbopack bundling
issue that broke the SDK's runtime schema loading, and two mutually-exclusive
environment-variable states in the seller for "strict schema validation" vs. "lenient
production mode." None of that is protocol-specific hand-waving — it's the normal
texture of making two independently-built systems actually interoperate.

---

## 3. What the AdCP protocol actually is

AdCP (Ad Context Protocol) is an open, [Apache-2.0](https://docs.adcontextprotocol.org)
standard, stewarded by the **AgenticAdvertising.org (AAO)** industry consortium
(publishers, agencies, platforms), for letting AI agents discover ad inventory, execute
campaigns, and manage creatives across any advertising platform through one common
interface — instead of every buyer/seller pair hand-rolling a bespoke integration.

### Transport layers

AdCP is organized into layers, each independently versioned:

| Layer | Concern |
|---|---|
| **L0 — Wire/Transport** | JSON over HTTP; message envelopes over **MCP** (Model Context Protocol, for AI-tool-calling clients like this project) or **A2A** (Agent-to-Agent, for direct agent orchestration with SSE streaming) |
| **L1 — Identity/Signing** | RFC 9421 HTTP message signatures; public-key resolution via a `brand.json` → JWKS discovery chain |
| **L2 — Auth/Registry** | Credential management, account scoping, the AAO agent/property registry |
| **L3 — Protocol Semantics** | Task lifecycle (sync/async/submitted), idempotency, standardized error codes |
| **L4 — Business Logic** | The actual seller-side inventory/pricing logic, or buyer-side campaign planning — this is where each implementation differs |

SDKs (`@adcp/sdk` for TypeScript, `adcp` for Python, `adcp-go` for Go) implement L0–L3
for you; L4 is what you build.

### The full task surface (what this project uses vs. what else exists)

AdCP defines dozens of tasks across several domains. This project calls four of them:

| Domain | Tasks this project calls | Other tasks in that domain |
|---|---|---|
| **Media Buy** | `get_products`, `create_media_buy` | `update_media_buy` (pause/resume/rebudget/extend/add packages), `get_media_buys` (list/filter existing buys), `get_media_buy_delivery` *(we do call this)* |
| **Creative** | `sync_creatives` | `build_creative` (AI-generated creative from a brief, via a **creative agent**), `list_creative_formats`, `list_creatives`, `preview_creative` |
| **Accounts** | *(none)* | `list_accounts`, `sync_accounts` (buyer-declared account registration), `get_account_financials` (credit limits, billing terms) |
| **Signals / Audiences** | *(none)* | `get_signals`, `activate_signal`, `sync_audiences` — onboarding third-party or first-party audience data for targeting |
| **Governance** | *(none)* | `check_governance`, `sync_plans`, `report_plan_outcome`, `get_plan_audit_logs` — brand-safety and compliance gates, human-review workflows, budget-authority controls |
| **Discovery** | *(implicitly, via the seller's `adagents.json`)* | `list_authorized_properties`, `get_adcp_capabilities` (what a given agent supports) |
| **Performance** | *(none)* | `provide_performance_feedback` — closes the loop so a seller (or its optimizer) can improve delivery against your stated goal |

### Capabilities this project doesn't touch, but the protocol supports

- **Multi-seller orchestration.** `@adcp/sdk` ships an `ADCPMultiAgentClient` /
  `AgentCollection` that fires the same task (e.g. `get_products`) across many sellers
  in parallel and lets you compare/aggregate results — a real buyer agent would rarely
  talk to just one seller.
- **Proposals and auction pricing.** `get_products` can return negotiable *proposals*
  (with allocation percentages a buyer commits to) instead of a flat catalog, and
  `pricing_options` can be auction-based (`bid_price`, `max_bid`) rather than fixed CPM.
- **AI-generated creative.** `build_creative` lets a *creative agent* (a separate AdCP
  role) generate ad creative from a natural-language brief and a brand kit, rather than
  the buyer supplying a pre-made asset like we do here.
- **Governance and brand safety.** `check_governance` lets a governance agent approve or
  reject a media buy against brand-safety policy, budget authority, or regulatory rules
  (e.g. EU DSA Annex III categories) *before* it executes — with a full audit trail via
  `get_plan_audit_logs`.
- **Signals/audience activation.** A buyer can pull in third-party audience segments via
  `get_signals` and `activate_signal`, or sync their own first-party audiences via
  `sync_audiences`, and target campaigns against them.
- **Async, long-running operations.** Any task can return a `submitted` envelope with a
  webhook callback instead of blocking — needed for real IO-signature workflows, human
  approval steps, or ad-server processing delays.
- **Compliance certification.** AAO runs a **storyboard**-based conformance suite; a
  seller that passes it earns an **"AAO Verified"** badge, giving buyers a trust signal
  before they ever send it real spend.

---

## 4. What a real-world buyer needs to actually purchase from a seller

Everything below is what's *missing* between this demo and a production buyer — useful
if you want to extend this project or understand what "real" looks like.

1. **A buyer agent implementation.** Either build one (as this project does, with
   `@adcp/sdk`/`adcp`/`adcp-go`), or use an existing AdCP-compatible buying tool.
2. **Seller discovery.** In production you don't hardcode a seller's URL — you discover
   it via:
   - the **AAO agent registry** (`registry` commands in the `adcp` CLI), or
   - a publisher's own `/.well-known/adagents.json` (the AdCP equivalent of
     `robots.txt`: it lists which agents are authorized to sell that publisher's
     inventory), or
   - a direct commercial relationship where the seller hands you an agent URL.
3. **A brand identity.** A `brand.json` (logo, colors, voice, tagline, and — for
   regulated categories — a contestation contact) hosted at your own domain. Sellers
   resolve this to render/validate creative and to satisfy governance obligations.
4. **Authentication credentials from the seller.** A bearer token or OAuth client
   registration, provisioned through the seller's own onboarding (there's no universal
   AdCP-wide credential — auth is bilateral, same as any API key today). In this
   project, that's the `test-token` our seed script created; in production it's
   whatever the publisher's sales/support team issues you.
5. **A billing relationship.** An **account** (`AccountReference` — either a seller-
   assigned `account_id` from `list_accounts`, or a buyer-declared one via
   `sync_accounts`) with payment terms, credit limits, and an invoiced entity — this is
   a real commercial contract, not just a technical registration. `get_account_financials`
   lets a buyer check its own credit standing before committing spend.
6. **Compliant creative assets**, or delegate to a creative agent's `build_creative` if
   you don't have pre-made assets in the exact format/dimensions a product requires.
7. **Governance setup**, if you're buying in a regulated vertical or your organization
   requires spend-approval workflows — a `governance_agent` bound to your account via
   `sync_governance`, which then gates every `create_media_buy` through `check_governance`.
8. **Request signing**, for any seller that requires it — RFC 9421 HTTP message
   signatures verified against your published JWKS, so the seller can cryptographically
   trust which agent is calling on a buyer's behalf.

None of this is optional complexity for its own sake — items 2–5 mirror exactly what
happens today when an agency signs an IO with a publisher; AdCP just makes the technical
half of that relationship (discovery, ordering, reporting) machine-speakable.

---

## 5. What a publisher needs to do to become a seller in this ecosystem

If you run ad inventory and want AI buying agents to be able to transact with you:

1. **Implement (or adopt) the seller-side tasks.** At minimum: `get_products`,
   `create_media_buy`, `sync_creatives`, `get_media_buy_delivery`. You can:
   - use the SDKs' server-side scaffolding (`@adcp/sdk`'s `createAdcpServer`, or the
     equivalent in the Python/Go SDKs) and write only your L4 business logic, or
   - fork/adapt the reference implementation this project runs
     ([`prebid/salesagent`](https://github.com/prebid/salesagent)) if you already run a
     GAM/Kevel/Triton-backed stack — it ships adapters for those, plus a mock adapter
     for testing.
2. **Wire up your actual ad server.** The reference seller's adapter layer
   (`src/adapters/`) is exactly the seam where "AdCP protocol logic" ends and "call our
   real ad server's API" begins — that's the part every seller genuinely has to write
   themselves, since it's specific to their infrastructure.
3. **Publish discovery files** on your own domain:
   - `/.well-known/adagents.json` — declares which buying agents/orchestrators are
     authorized to represent your properties, and under what catalog/placement terms.
   - `/.well-known/brand.json` — your own brand identity, if you also act as an
     advertiser-facing brand (not just inventory).
4. **Register in the AAO registry** so buyer agents can discover you without a prior
   bilateral integration — the whole point of a shared protocol over one-off deals.
5. **Set up accounts, currencies, and pricing.** Define your `products` (with
   `pricing_options` — fixed CPM, auction, flat-rate, etc.), `currency_limits`, and the
   accounts/principals you'll grant buyers access to (this project's `seed_demo_data.py`
   does exactly this, at toy scale, against the reference seller's own schema).
6. **Decide your governance posture.** Do you require a `governance_agent` on buyer
   accounts before accepting orders? What creative review/approval flow runs before a
   `sync_creatives` call is considered live?
7. **Pass conformance testing.** Run the AAO **storyboard** compliance suite against
   your implementation (`adcp storyboard run <your-agent-url>` via the CLI) — passing
   grades you the **"AAO Verified"** badge, which is the trust signal buyers actually
   look for before sending real spend to an agent they've never dealt with.
8. **Handle authentication and (optionally) request signing.** Issue bearer
   tokens/OAuth clients to buyers you onboard, and — if you want strong anti-spoofing
   guarantees — publish a JWKS and require RFC 9421-signed requests, verifying the
   signer against each buyer's own published key.
9. **Decide sync vs. async.** For anything that takes real processing time (IO
   signature, human ad-ops review, ad-server propagation delay), return AdCP's
   `submitted` task envelope with a webhook callback rather than blocking the buyer's
   request — exactly the pattern this project had to account for when the reference
   seller returns `status: "submitted"` even on an instantly-resolved mock buy.

The [`seller/README.md`](../seller/README.md) in this repo is a worked example of steps
1, 2 (mock adapter), and 5, including every environment-variable and setup-checklist
gotcha we hit standing up a real instance of this seller from scratch.
