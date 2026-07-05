# AdCP Campaign Copilot

https://github.com/user-attachments/assets/replace-me

*(Demo above ↑ — replace with GitHub's auto-generated embed for
[`docs/demo.mov`](docs/demo.mov) once uploaded; see "Adding the demo video" below.)*

An AI buyer agent that runs an advertising campaign end-to-end over the
[Ad Context Protocol (AdCP)](https://docs.adcontextprotocol.org/docs/intro) — an open
standard that lets AI agents discover ad inventory, buy media, and manage creatives
across publishers through a common API.

Type a plain-English brief ("Run a $5,000 CTV campaign targeting sports fans in
August") and the agent:

1. **Parses** the brief into structured intent (budget, flight dates, audience, formats)
   using an LLM.
2. **Discovers** matching inventory by calling AdCP's `get_products` against a seller.
3. **Ranks** the returned products against the brief and explains its pick.
4. **Buys** the winning product via `create_media_buy`.
5. **Syncs** a sample creative to the new package via `sync_creatives`.
6. **Reports** simulated delivery via `get_media_buy_delivery`.

Every step streams into a live timeline in the UI, ending in a campaign summary card.

This project runs entirely for free: the seller is a local Docker container (no cloud
account needed), and LLM calls are low-volume enough to stay near $0 on a normal API key.

**For a deeper explanation** — full architecture, what AdCP supports beyond what this
project uses, and what a real buyer/seller needs to transact in production — see
[`docs/OVERVIEW.md`](docs/OVERVIEW.md).

### Adding the demo video's inline player

`docs/demo.mov` is committed to this repo, so once it's pushed you can click it in
GitHub's file browser and it'll play inline there. To get it playing at the *top* of
this README too (the way GitHub renders videos dropped into an issue/PR), GitHub only
generates that special embed URL through its own web UI upload flow — it can't be
pre-generated from the command line:

1. Push this repo to GitHub first.
2. Open this file (`README.md`) in the GitHub web editor, or open a new issue.
3. Drag `docs/demo.mov` from Finder directly into the comment/edit box.
4. GitHub uploads it and inserts something like
   `https://github.com/user-attachments/assets/xxxxxxxx-xxxx-...` — copy that line and
   replace the placeholder at the top of this file with it, then commit.

## Why this exists

AdCP is a genuinely new, emerging standard (backed by an industry consortium of
publishers, agencies, and platforms) for letting AI agents transact ad inventory instead
of every buyer/seller pair hand-rolling an integration. This project is a from-scratch
implementation of the **buyer side** as an agent, built to learn the protocol and show
end-to-end agentic orchestration against a real (if sandboxed) spec implementation.

## Architecture

```
adcp-campaign-copilot/
  seller/              instructions to run the free local reference seller (Docker)
  packages/agent/       core buyer-agent logic, framework-free TypeScript
    src/adcpClient.ts    typed wrapper around @adcp/sdk's SingleAgentClient
    src/briefParser.ts   LLM calls: brief -> structured intent, and product ranking
    src/orchestrator.ts  the discover -> buy -> sync -> summarize event loop
  apps/web/             Next.js UI
    app/api/campaign/route.ts   streams orchestrator events over SSE
    app/page.tsx                 chat-style brief input + live timeline + summary
```

The buyer agent talks to the seller over MCP using the official
[`@adcp/sdk`](https://github.com/adcontextprotocol/adcp-client) TypeScript SDK, which
handles AdCP's wire protocol, request signing, and async task polling.

## Setup

### 1. Start the seller (free, local)

See [seller/README.md](seller/README.md) — clones and runs the official
[`prebid/salesagent`](https://github.com/prebid/salesagent) reference implementation via
Docker Compose. No cloud account required.

### 2. Configure the buyer agent

```bash
cp apps/web/.env.example apps/web/.env.local
```

Fill in `ADCP_SELLER_ACCOUNT_ID` (from the seller's `list_accounts`/admin UI) and
`ANTHROPIC_API_KEY`.

### 3. Install and run

```bash
npm install
npm run dev
```

Open `http://localhost:3000`, submit a brief, and watch the timeline. Cross-check the
seller's admin UI (`http://localhost:8000/admin`) to confirm the media buy actually
landed there — proof the two agents genuinely spoke AdCP to each other.

## Testing

```bash
npm test
```

Runs the orchestrator's unit tests against a stubbed seller client (no network or
running seller required).

## Verified end-to-end

Confirmed working against a real, locally-running `prebid/salesagent` seller and a real
Anthropic API call: brief parsing → `get_products` → LLM ranking → `create_media_buy` →
`sync_creatives` → `get_media_buy_delivery` → summary card, all through the actual
Next.js UI. See [seller/README.md](seller/README.md) for the exact seeded tenant/account
setup this was tested against, and the "known interop gaps" note below for the two
wire-format issues that came up along the way.

### Two dev-loop gotchas worth knowing before you start

- **Config changes to `apps/web/next.config.ts` and edits to `packages/agent/src/**`
  require restarting `next dev`.** `@adcp-copilot/agent` resolves through its built
  `dist/` output via normal Node module resolution (not live TS transpilation), so after
  editing anything in `packages/agent/src`, run `npm run build --workspace=packages/agent`
  and restart the dev server — Turbopack won't pick up the change otherwise.
- **`@adcp/sdk` must be excluded from the server bundle.** It reads its JSON schema
  bundle from disk at runtime via `__dirname`-relative paths; bundling it into the
  Turbopack server build rewrites those paths and breaks the lookup (`AdCP schema data
  for version "x.y.z" not found`). Already handled via `serverExternalPackages:
  ["@adcp/sdk"]` in `next.config.ts` — mention it here so nobody "fixes" that away.

## Notes on the AdCP spec surface used here

AdCP 3.x's `create_media_buy` and `sync_creatives` payloads are intentionally rich
(pricing options, brand references, structured creative asset slots, governance hooks,
etc.) to cover broadcast, programmatic, and direct-deal buying in one protocol. This
project implements a deliberately narrow slice — one product, one CPM-style pricing
option, one hosted-video creative — sufficient to demonstrate a real, working handshake.
Extending it (multiple packages, auction pricing, format negotiation, governance) is
straightforward from the same `SellerAgentClient` wrapper.

### Known interop gaps between `@adcp/sdk` and this reference seller

Getting a real handshake working surfaced two genuine version-skew issues between the
TypeScript client (`@adcp/sdk` v9.7, targeting AdCP 3.1) and `prebid/salesagent`'s
current `sync_creatives` implementation — both handled in `adcpClient.ts`:

- **`assignments` shape.** The spec (and the SDK's client-side zod validator) expects
  an array of `{ creative_id, package_id }`. This seller's actual function signature
  takes a legacy `{ creative_id: [package_id, ...] }` map. The SDK's request validator
  enforces the array shape *unconditionally* — it isn't controlled by the
  `validation.requests`/`responses` config passed to `createSingleAgentClient` (that
  only gates AJV JSON-Schema conformance checks, not this separate zod pass). We work
  around it with `{ skipAccountValidation: true }` — an internal option the SDK's own
  storyboard/compliance runner uses for exactly this kind of known-nonstandard payload.
- **`format_id` null fields.** This seller's Pydantic models serialize unset optional
  fields (`width`, `height`, `duration_ms`) as explicit JSON `null` rather than omitting
  them. The SDK's zod schema for `format_id` accepts them *omitted* but rejects an
  explicit `null` for a `number` field. We strip these before re-using a
  seller-discovered `format_id` on a `sync_creatives` call.
