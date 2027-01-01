import { afterEach, expect, it, vi } from 'vitest';
import {
  authorizationRequest,
  registeredClient,
  registeredClients,
} from '../lib/mcp-authorization';

const native = {
  client_id: 'https://chatgpt.com/oauth/codex/client.json',
  client_name: 'Codex',
  redirect_uris: ['http://127.0.0.1/callback'],
  token_endpoint_auth_method: 'none',
  application_type: 'native',
  cimd: true,
};
const configure = (...clients: unknown[]) =>
  vi.stubEnv('T3X_MCP_OAUTH_CLIENTS', JSON.stringify(clients));

afterEach(() => {
  vi.unstubAllEnvs();
});

it('allows a native client to choose only the port on its registered loopback address', () => {
  configure(native);
  for (const port of [1, 80, 48170, 65535]) {
    expect(
      registeredClient(native.client_id, 'http://127.0.0.1:' + port + '/callback')
    ).toMatchObject(native);
  }
  const loopback = '127.0.0.1:47123';
  for (const bad of [
    'http://localhost:47123/callback',
    'http://127.1:47123/callback',
    `http://${loopback}/callback?next=elsewhere`,
    `http://${loopback}/callback#extra`,
    `http://${loopback}/other/../callback`,
    `http://${loopback}/callback/`,
    `http://${loopback}@other.test/callback`,
    `http://other.test@${loopback}/callback`,
    'http://127.0.0.1:0/callback',
    'http://127.0.0.1:65536/callback',
    `https://${loopback}/callback`,
  ])
    expect(() => registeredClient(native.client_id, bad)).toThrow(/return address/);
  expect(() => registeredClient(native.client_id + '/other', native.redirect_uris[0])).toThrow(
    /not registered/
  );
});

it('keeps legacy, fixed-port, web and HTTPS registrations exact', () => {
  for (const client of [
    { ...native, application_type: undefined, cimd: undefined },
    { ...native, application_type: 'web' },
    { ...native, redirect_uris: ['http://127.0.0.1:1234/callback'] },
    { ...native, redirect_uris: ['https://example.test/callback'] },
  ]) {
    configure(client);
    const address = client.redirect_uris[0];
    expect(registeredClient(client.client_id, address).client_name).toBe('Codex');
    const changed = new URL(address);
    changed.port = '5678';
    expect(() => registeredClient(client.client_id, changed.href)).toThrow(/return address/);
  }
});

it('keeps the ChatGPT HTTPS callback separate from Codex and any legacy ID', () => {
  const callback = 'https://chatgpt.com/connector_platform_oauth_redirect';
  const chat = {
    client_id: 'https://chatgpt.com/oauth/client.json',
    client_name: 'ChatGPT',
    redirect_uris: [callback],
    token_endpoint_auth_method: 'private_key_jwt',
    token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
    cimd: true,
  };
  configure(native, chat, {
    client_id: 'codex',
    client_name: 'ChatGPT',
    redirect_uris: [callback],
  });
  expect(registeredClient(chat.client_id, callback)).toMatchObject(chat);
  expect(registeredClient('codex', callback).client_name).toBe('ChatGPT');
  for (const client of [chat.client_id, 'codex']) {
    expect(() => registeredClient(client, callback + '/')).toThrow(/return address/);
    expect(() => registeredClient(client, 'http://127.0.0.1:45678/callback')).toThrow(
      /return address/
    );
  }
  expect(() => registeredClient(native.client_id, callback)).toThrow(/return address/);
});

it('rejects an invalid document or ambiguous registration before advertising support', () => {
  for (const client of [
    { ...native, client_id: 'http://untrusted.test/doc' },
    { ...native, client_id: 'https://untrusted.test/' },
    { ...native, client_id: 'https://untrusted.test/client.json#' },
    { ...native, token_endpoint_auth_method: 'client_secret_basic' },
    { ...native, token_endpoint_auth_methods_supported: ['private_key_jwt'] },
    { ...native, redirect_uris: ['http://remote.test/callback'] },
  ]) {
    configure(client);
    expect(registeredClients).toThrow(/registry/);
  }
  configure(native, native);
  expect(registeredClients).toThrow(/registry/);
});

it('accepts only known nested scopes and never adds an unrequested higher mode', () => {
  configure(native);
  const config = {
    resource: new URL('https://mcp.example.test/mcp'),
    issuer: new URL('https://example.test'),
    secret: '',
  };
  const request = (scope: string) =>
    authorizationRequest(
      new URLSearchParams({
        response_type: 'code',
        client_id: native.client_id,
        redirect_uri: 'http://127.0.0.1:12345/callback',
        resource: config.resource.href,
        code_challenge: 'x'.repeat(43),
        code_challenge_method: 'S256',
        scope,
      }),
      config
    );
  expect(request('repository:read repository:prepare').mode).toBe('prepare');
  expect(request('repository:read repository:read').mode).toBe('read');
  // Renewing access says nothing about what the app may do.
  expect(request('repository:read offline_access').mode).toBe('read');
  expect(request('offline_access').mode).toBe('commit');
  for (const invalid of ['', 'admin', 'repository:read\trepository:commit']) {
    expect(() => request(invalid)).toThrow(/scope/);
  }
});
