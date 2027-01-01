import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockCreateMcpServer,
  mockConnect,
  mockConsoleError,
  mockProcessExit,
  stdioTransportInstances,
} = vi.hoisted(() => ({
  mockCreateMcpServer: vi.fn(),
  mockConnect: vi.fn(() => Promise.resolve()),
  mockConsoleError: vi.fn(),
  mockProcessExit: vi.fn((code?: number) => {
    throw new Error(`process.exit:${code ?? 0}`);
  }),
  stdioTransportInstances: [] as unknown[],
}));

vi.mock('@t3x-dev/mcp-lib', () => ({
  createMcpServer: (...args: unknown[]) => mockCreateMcpServer(...args),
}));

vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: class MockStdioServerTransport {
    constructor() {
      stdioTransportInstances.push(this);
    }
  },
}));

import { managedMcpCapabilities } from '../http.js';

describe('apps/mcp entrypoint', () => {
  const originalTransport = process.env.T3X_TRANSPORT;
  const originalConsoleError = console.error;
  const originalProcessExit = process.exit;

  beforeEach(() => {
    vi.resetModules();
    mockCreateMcpServer.mockReset();
    mockConnect.mockReset();
    mockConnect.mockResolvedValue(undefined);
    mockConsoleError.mockReset();
    mockProcessExit.mockReset();
    stdioTransportInstances.length = 0;

    mockCreateMcpServer.mockReturnValue({
      server: {
        connect: mockConnect,
      },
    });

    console.error = mockConsoleError;
    process.exit = mockProcessExit as typeof process.exit;
    vi.stubEnv('T3X_MCP_CAPABILITIES', undefined);
    delete process.env.T3X_TRANSPORT;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    if (originalTransport !== undefined) {
      process.env.T3X_TRANSPORT = originalTransport;
    } else {
      delete process.env.T3X_TRANSPORT;
    }

    console.error = originalConsoleError;
    process.exit = originalProcessExit;
  });

  it('offers the set of a connected app by default', async () => {
    await import('../index.ts');

    expect(mockCreateMcpServer).toHaveBeenCalledWith({
      capabilities: managedMcpCapabilities,
      onDiagnostic: expect.any(Function),
    });
    expect(stdioTransportInstances).toHaveLength(1);
    expect(mockConnect).toHaveBeenCalledWith(stdioTransportInstances[0]);
  });

  it('requires the authenticated capability profile for HTTP transport', async () => {
    process.env.T3X_TRANSPORT = 'http';

    await expect(import('../index.ts')).rejects.toThrow('process.exit:1');

    expect(mockCreateMcpServer).not.toHaveBeenCalled();
    expect(mockConnect).not.toHaveBeenCalled();
    expect(mockConsoleError).toHaveBeenCalledWith('HTTP transport requires T3X_MCP_CAPABILITIES.');
  });

  it('fails fast for unknown transports', async () => {
    process.env.T3X_TRANSPORT = 'websocket';

    await expect(import('../index.ts')).rejects.toThrow('process.exit:1');

    expect(mockConnect).not.toHaveBeenCalled();
    expect(mockConsoleError).toHaveBeenCalledWith('Unknown T3X_TRANSPORT. Use stdio or http.');
  });
});
