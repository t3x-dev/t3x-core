import fs from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';
import { EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';

// Load .env from monorepo root so NEXT_PUBLIC_* vars are available in local dev
const rootEnvPath = path.resolve(__dirname, '../../.env');
if (process.env.T3X_E2E_MCP_ISOLATED !== '1' && fs.existsSync(rootEnvPath)) {
  for (const line of fs.readFileSync(rootEnvPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx);
    const value = trimmed.slice(eqIdx + 1);
    if (!process.env[key]) process.env[key] = value;
  }
}

// Configure global fetch proxy for server-side requests (e.g., NextAuth Google OAuth).
// Required in environments where google.com is not directly accessible.
const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
if (proxyUrl) {
  const noProxy = [process.env.NO_PROXY || process.env.no_proxy, 'localhost', '127.0.0.1', '::1']
    .filter(Boolean)
    .join(',');
  setGlobalDispatcher(new EnvHttpProxyAgent({ noProxy }));
  console.log(`[proxy] Global fetch proxy configured: ${proxyUrl}`);
}

const nextConfig: NextConfig = {
  // Next dev otherwise prints the raw request URL before Web can discard legacy task text.
  logging: {
    incomingRequests: {
      ignore: [
        /^\/settings\/agent-access(?:\/|\?|$)/,
        /^\/api\/v1\/mcp-delegations(?:\/|\?|$)/,
        /^\/api\/mcp-oauth\/token(?:\?|$)/,
        /^\/login\?.*callbackUrl=/i,
      ],
    },
  },
  // Output standalone for Docker deployment
  output: 'standalone',
  // Transpile workspace packages
  transpilePackages: ['@t3x-dev/core', '@t3x-dev/storage', '@t3x-dev/transition', '@t3x-dev/yops'],
  // Externalize packages with binary/WASM files that bundler cannot handle
  // - postgres: has binary data files (for Docker/production)
  serverExternalPackages: ['postgres'],
  // Next.js 16: Enable Turbopack (default bundler)
  turbopack: {},
  experimental: {
    // Next 16.1 enables Turbopack filesystem cache for dev by default.
    // It can corrupt the local .next/dev task DB during rapid rebuilds.
    turbopackFileSystemCacheForDev: false,
  },
  // Hide the dev indicator floating ball (N button) in development
  devIndicators: false,
  async headers() {
    return [
      {
        source: '/settings/agent-access/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        // A shared link is a secret address: keep it out of searches and other sites' logs.
        source: '/share/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        ],
      },
      {
        source: '/login',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
    ];
  },
  async redirects() {
    // Old addresses of pages that became part of another one. Next keeps the query.
    const moved = [
      ['/explore/browse', '/explore'],
      ['/settings/access', '/settings/connections'],
      ['/settings/api-tokens', '/settings/connections'],
      ['/settings/github', '/settings/connections'],
      ['/settings/recipes', '/settings/automations'],
      ['/settings/webhooks', '/settings/automations'],
      ['/settings/model-access', '/settings/provider-credentials'],
      ['/settings/preferences', '/settings'],
      ['/settings/help', '/settings'],
    ];
    return moved.map(([source, destination]) => ({ source, destination, permanent: false }));
  },
  async rewrites() {
    const apiOrigin = (process.env.T3X_API_URL || 'http://localhost:8000').replace(/\/$/, '');
    return [{ source: '/ws', destination: `${apiOrigin}/ws` }];
  },
};

export default nextConfig;
