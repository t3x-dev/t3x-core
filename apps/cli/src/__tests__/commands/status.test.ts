/**
 * CLI Status Commands Tests
 */

import { stripVTControlCharacters } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockClient = {
  health: vi.fn(),
  status: vi.fn(),
};

vi.mock('@t3x-dev/api-client', () => ({
  createClient: vi.fn(() => mockClient),
}));

const mockSpinner = { start: vi.fn(), stop: vi.fn(), succeed: vi.fn(), fail: vi.fn() };
vi.mock('ora', () => ({
  default: vi.fn(() => mockSpinner),
}));

const mockLog = vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});
const mockExit = vi.spyOn(process, 'exit').mockImplementation((() => {}) as never);

import { Command } from 'commander';
import { registerStatusCommands } from '../../commands/status.js';

function createProgram() {
  const program = new Command();
  program.exitOverride();
  registerStatusCommands(program);
  return program;
}

describe('registerStatusCommands', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('health', () => {
    it('shows healthy status', async () => {
      mockClient.health.mockResolvedValue({
        status: 'ok',
        version: '1.0.0',
        uptime: 5,
      });

      const program = createProgram();
      await program.parseAsync(['node', 'test', 'health']);

      expect(mockClient.health).toHaveBeenCalled();
      expect(mockSpinner.stop).toHaveBeenCalled();
    });

    it('shows unhealthy status', async () => {
      mockClient.health.mockResolvedValue({
        status: 'error',
        version: '1.0.0',
        uptime: 5,
      });

      const program = createProgram();
      await program.parseAsync(['node', 'test', 'health']);

      expect(mockSpinner.stop).toHaveBeenCalled();
    });

    it('handles health payload without extra fields', async () => {
      mockClient.health.mockResolvedValue({
        status: 'ok',
        version: '1.0.0',
        uptime: 5,
      });

      const program = createProgram();
      await program.parseAsync(['node', 'test', 'health']);

      expect(mockSpinner.stop).toHaveBeenCalled();
    });

    it('handles error', async () => {
      mockClient.health.mockRejectedValue(new Error('Connection refused'));

      const program = createProgram();
      await program.parseAsync(['node', 'test', 'health']);

      expect(mockExit).toHaveBeenCalledWith(1);
    });
  });

  describe('status', () => {
    it.each([
      { status: 'ok', uptime: 125, database: 'connected', connected: 'Yes' },
      { status: 'degraded', uptime: 0, database: 'disconnected', connected: 'No' },
    ])('shows the API status when the database is $database', async ({
      status,
      uptime,
      database,
      connected,
    }) => {
      mockClient.status.mockResolvedValue({
        status,
        version: '1.2.3',
        uptime,
        database,
        projects_count: 'available',
      });

      await createProgram().parseAsync(['node', 'test', 'status']);

      const output = stripVTControlCharacters(mockLog.mock.calls.flat().join('\n'));
      expect(output).toContain(`Status: ${status}`);
      expect(output).toContain('Version: 1.2.3');
      expect(output).toContain(`Uptime: ${uptime}s`);
      expect(output).toContain(`Connected: ${connected}`);
      expect(output).not.toMatch(/undefined|NaN|Environment:|Type:/);
      expect(mockSpinner.stop).toHaveBeenCalled();
      expect(mockExit).not.toHaveBeenCalled();
    });

    it('handles error', async () => {
      mockClient.status.mockRejectedValue(new Error('Timeout'));

      const program = createProgram();
      await program.parseAsync(['node', 'test', 'status']);

      expect(mockExit).toHaveBeenCalledWith(1);
    });
  });
});
