function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const config = {
  adcpSellerUri: () => process.env.ADCP_SELLER_URI ?? "http://localhost:8000/mcp/",
  adcpAuthToken: () => process.env.ADCP_SELLER_AUTH_TOKEN,
  adcpAccountId: () => requireEnv("ADCP_SELLER_ACCOUNT_ID"),
  brandDomain: () => process.env.ADCP_BRAND_DOMAIN ?? "example.com",
  anthropicApiKey: () => requireEnv("ANTHROPIC_API_KEY"),
  sampleCreative: () => ({
    url: process.env.SAMPLE_CREATIVE_URL ?? "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    width: 1920,
    height: 1080,
  }),
};
