import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@adcp-copilot/agent"],
  // @adcp/sdk reads its JSON schema bundle from disk at runtime via
  // __dirname-relative paths. Bundling it into the server build rewrites
  // those paths (they show up as "/ROOT/..." in errors) and breaks the
  // lookup entirely. Keep it external so Node resolves it normally from
  // node_modules.
  serverExternalPackages: ["@adcp/sdk"],
};

export default nextConfig;
