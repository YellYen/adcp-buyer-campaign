# Seller: Prebid Sales Agent (local, free)

The buyer agent in this repo needs an AdCP-compliant seller to talk to. Rather than
building one from scratch, we use the official open-source reference implementation:
[`prebid/salesagent`](https://github.com/prebid/salesagent) — a full AdCP sales agent
with mock inventory, runnable entirely on your machine at no cost.

These steps are the exact ones that got a real buyer↔seller handshake working end to
end on macOS with no prior Docker install.

## 1. Container runtime (Colima, if you don't already have Docker)

```bash
brew install colima docker docker-compose docker-buildx
mkdir -p ~/.docker && cat > ~/.docker/config.json <<'EOF'
{ "cliPluginsExtraDirs": ["/opt/homebrew/lib/docker/cli-plugins"] }
EOF
colima start --cpu 4 --memory 6 --disk 40
```

The default Colima VM (2GiB RAM) is **too small** — the build gets OOM-killed. Use at
least `--memory 6`.

## 2. Clone and start the seller

```bash
git clone https://github.com/prebid/salesagent.git
cd salesagent
cat >> .env <<'EOF'
CREATE_DEMO_TENANT=true
ENVIRONMENT=production
ADCP_TESTING=true
EOF
docker compose up -d --build
```

Why those three `.env` flags, beyond the project's own quick-start:
- `ENVIRONMENT=production` — the dev-mode default rejects any MCP request carrying
  fields it doesn't recognize (including the `adcp_version`/`adcp_major_version`
  envelope fields the `@adcp/sdk` client sends on every call). Production mode strips
  unknown fields instead of erroring. Without this, **every** tool call fails.
- `ADCP_TESTING=true` — lets the tenant's setup checklist treat the mock ad adapter as
  "fully configured" so `create_media_buy` isn't blocked pending real ad-server setup.

This starts:
- MCP server at `http://localhost:8000/mcp/` — what our buyer agent talks to.
- Admin UI at `http://localhost:8000/admin` (login: `test_super_admin@example.com` /
  `test123`).
- A2A endpoint at `http://localhost:8000/a2a` (not used by this project).

## 3. Seed a working tenant, account, and product

`CREATE_DEMO_TENANT=true` alone creates a tenant with **no** principal, account, or
products in this compose setup (its demo-seeding path is bypassed by an earlier
single-tenant bootstrap step). Run the seed script in this directory instead — it uses
the app's own ORM models so it can't drift from the current schema:

```bash
cp ../seed_demo_data.py .        # copy into the bind-mounted repo root
docker compose exec adcp-server python /app/seed_demo_data.py
```

This creates:
- A mock ad adapter + USD currency limit for tenant `default`.
- An authorized property (`example.com`) tagged `default`.
- A principal + account both named `copilot_buyer`, with a fixed bearer token
  `test-token`, granted access to the account.
- One product, `ctv_sports`, with a `cpm_usd_fixed` pricing option at $25 CPM, using the
  `video_vast` creative format (must be one of the seller's actually-registered formats
  — check with `list_creative_formats`; made-up format ids fail silently at
  creative-sync time rather than at product-creation time).
- Disables the tenant's setup-mode SSO blocker (adds a demo `TenantAuthConfig` row and
  clears `auth_setup_mode`) so `create_media_buy` isn't blocked by the setup checklist.

Idempotent — safe to re-run after restarting the stack.

## 4. Verify

```bash
npx adcp http://localhost:8000/mcp/ --auth test-token get_products '{"brief":"sports video"}'
```

You should see `ctv_sports` come back with a `pricing_options[0].pricing_option_id` of
`cpm_usd_fixed`. From there, `create_media_buy` / `sync_creatives` /
`get_media_buy_delivery` all work — see `packages/agent/src/adcpClient.ts` for the exact
request shapes this seller expects (a couple of fields — e.g. `sync_creatives`'
`assignments` map and `format_id` vs `format_kind` — follow this seller's own tool
signatures rather than the newer `@adcp/sdk` types, since this reference implementation
hasn't caught up to every corner of the spec it targets).

## Buyer-agent config

Use these values in `apps/web/.env.local`:

```
ADCP_SELLER_URI=http://localhost:8000/mcp/
ADCP_SELLER_ACCOUNT_ID=copilot_buyer
ADCP_BRAND_DOMAIN=example.com
```

(The seller doesn't check the Bearer token value's format — it's a lookup key. Use
`test-token`, matching the seed script above, wherever the buyer agent needs an
`authToken`.)

## Admin UI login vs. buyer agent: pick one at a time

`ENVIRONMENT=production` (needed for the buyer agent's MCP calls — see step 2) and the
admin UI's test-login button are in direct conflict, both gated by the same env var —
**and there's a second, independent toggle involved too.** Both must be flipped together
and flipped back together, or you'll get one of two errors:

- Forget to disable `ENVIRONMENT=production` → test-login 404s.
- Forget to revert `tenants.auth_setup_mode` back to `false` → `create_media_buy` fails
  with `VALIDATION_ERROR: ... Single Sign-On (SSO): CRITICAL: Configure SSO and disable
  setup mode` (the setup checklist's SSO item requires `auth_setup_mode = false`).

Why: `ENVIRONMENT=production` makes `is_admin_production()` return true, which
unconditionally 404s the `/test/auth` endpoint the "Log in to Dashboard" button posts
to, regardless of `auth_setup_mode`. But `auth_setup_mode = true` is *also* required for
`/test/auth` to succeed once `ENVIRONMENT=production` is off. So logging in requires
**both** flipped; running the buyer agent requires **both** reverted.

To browse the admin UI and see media buys land visually:

```bash
# 1. Disable production mode and re-enable tenant setup mode
sed -i.bak 's/^ENVIRONMENT=production$/# ENVIRONMENT=production/' .env
docker compose up -d adcp-server
docker exec salesagent-postgres-1 psql -U adcp_user -d adcp -c \
  "UPDATE tenants SET auth_setup_mode=true WHERE tenant_id='default';"
# ...log in at http://localhost:8000/admin (test_tenant_admin@example.com / test123),
# browse Recent Media Buys, etc...

# 2. When done, revert BOTH so the buyer agent works again
sed -i.bak 's/^# ENVIRONMENT=production$/ENVIRONMENT=production/' .env
docker compose up -d adcp-server
docker exec salesagent-postgres-1 psql -U adcp_user -d adcp -c \
  "UPDATE tenants SET auth_setup_mode=false WHERE tenant_id='default';"
```

`tenant_auth_configs.oidc_enabled` (added by the seed script) should stay `true`
throughout — that one isn't part of the toggle, it's permanently required for the SSO
checklist item's other half (`sso_enabled`).

Until you need to look at the UI, prefer verifying media buys via `psql` or the `adcp`
CLI instead — both work regardless of either flag:

```bash
docker exec salesagent-postgres-1 psql -U adcp_user -d adcp -c \
  "SELECT media_buy_id, status, budget, start_time, end_time FROM media_buys ORDER BY created_at DESC LIMIT 5;"

npx adcp http://localhost:8000/mcp/ --auth test-token get_media_buys '{"account":{"account_id":"copilot_buyer"}}'
```

## Stopping / resetting

```bash
docker compose down       # stop
docker compose down -v    # stop + wipe the Postgres volume for a clean slate
```
