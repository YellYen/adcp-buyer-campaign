"""One-off seed script: adds a mock adapter, a sandbox account/principal, an
authorized property, and one product with a CPM pricing option to the existing
'default' tenant, so the AdCP Campaign Copilot buyer agent has something to
discover and buy. Run inside the adcp-server container:

    docker compose exec adcp-server python /app/seed_demo_data.py
"""

from datetime import UTC, datetime

from sqlalchemy import select

from src.core.database.database_session import get_db_session
from src.core.database.models import (
    AdapterConfig,
    Account,
    AgentAccountAccess,
    AuthorizedProperty,
    CurrencyLimit,
    PricingOption,
    Principal,
    Product,
    Tenant,
    TenantAuthConfig,
)

TENANT_ID = "default"
PRINCIPAL_TOKEN = "test-token"

with get_db_session() as session:
    tenant = session.scalars(select(Tenant).filter_by(tenant_id=TENANT_ID)).first()
    if tenant and tenant.auth_setup_mode:
        tenant.auth_setup_mode = False
        print("disabled auth_setup_mode")

    if not session.query(TenantAuthConfig).filter_by(tenant_id=TENANT_ID).first():
        session.add(
            TenantAuthConfig(
                tenant_id=TENANT_ID,
                oidc_enabled=True,
                oidc_provider="google",
                oidc_discovery_url="https://accounts.google.com/.well-known/openid-configuration",
                oidc_client_id="demo-client-id",
            )
        )
        print("added TenantAuthConfig (demo SSO)")

    if not session.query(AdapterConfig).filter_by(tenant_id=TENANT_ID).first():
        session.add(AdapterConfig(tenant_id=TENANT_ID, adapter_type="mock", mock_dry_run=False))
        print("added AdapterConfig")

    if not session.query(CurrencyLimit).filter_by(tenant_id=TENANT_ID, currency_code="USD").first():
        session.add(
            CurrencyLimit(
                tenant_id=TENANT_ID,
                currency_code="USD",
                min_package_budget=0,
                max_daily_package_spend=100000,
            )
        )
        print("added CurrencyLimit")

    if not session.query(AuthorizedProperty).filter_by(tenant_id=TENANT_ID, property_id="default-property").first():
        session.add(
            AuthorizedProperty(
                property_id="default-property",
                tenant_id=TENANT_ID,
                property_type="website",
                name="Default Property",
                identifiers=[{"type": "domain", "value": "example.com"}],
                tags=["default"],
                publisher_domain="example.com",
                verification_status="verified",
            )
        )
        print("added AuthorizedProperty")

    if not session.query(Principal).filter_by(access_token=PRINCIPAL_TOKEN).first():
        session.add(
            Principal(
                tenant_id=TENANT_ID,
                principal_id="copilot_buyer",
                name="Campaign Copilot",
                platform_mappings={"mock": {"advertiser_id": "copilot-buyer"}},
                access_token=PRINCIPAL_TOKEN,
            )
        )
        print("added Principal")

    if not session.query(Account).filter_by(tenant_id=TENANT_ID, account_id="copilot_buyer").first():
        session.add(
            Account(
                tenant_id=TENANT_ID,
                account_id="copilot_buyer",
                name="Campaign Copilot Sandbox Account",
                status="active",
                principal_id="copilot_buyer",
                platform_mappings={"mock": {"advertiser_id": "copilot-buyer"}},
                sandbox=True,
                created_at=datetime.now(UTC),
                updated_at=datetime.now(UTC),
            )
        )
        print("added Account")

    if not session.query(AgentAccountAccess).filter_by(
        tenant_id=TENANT_ID, principal_id="copilot_buyer", account_id="copilot_buyer"
    ).first():
        session.add(
            AgentAccountAccess(tenant_id=TENANT_ID, principal_id="copilot_buyer", account_id="copilot_buyer")
        )
        print("added AgentAccountAccess")

    if not session.query(Product).filter_by(tenant_id=TENANT_ID, product_id="ctv_sports").first():
        session.add(
            Product(
                tenant_id=TENANT_ID,
                product_id="ctv_sports",
                name="CTV Sports Package",
                description="Pre-roll video ads across sports CTV content",
                # Must reference a format_id this seller actually has registered
                # (see `list_creative_formats`) — arbitrary ids fail silently at
                # creative-sync time rather than at product-creation time.
                format_ids=[{"agent_url": "https://creative.adcontextprotocol.org/", "id": "video_vast"}],
                targeting_template={"content_cat_any_of": ["sports"]},
                delivery_type="guaranteed",
                is_custom=False,
                countries=["United States"],
                channels=["video"],
                property_tags=["default"],
                delivery_measurement={"provider": "publisher"},
            )
        )
        session.flush()
        session.add(
            PricingOption(
                tenant_id=TENANT_ID,
                product_id="ctv_sports",
                pricing_model="cpm",
                rate=25.00,
                currency="USD",
                is_fixed=True,
            )
        )
        print("added Product + PricingOption (ctv_sports)")

    session.commit()

print("\nDone. Principal token:", PRINCIPAL_TOKEN, "| account_id: copilot_buyer")
