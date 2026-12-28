/**
 * Status Commands
 */

import chalk from 'chalk';
import type { Command } from 'commander';
import { createSpinner, error, getClientWithAuth } from '../utils.js';

export function registerStatusCommands(program: Command): void {
  // Health check
  program
    .command('health')
    .description('Check API health')
    .action(async () => {
      const spinner = createSpinner('Checking health...');
      spinner.start();

      try {
        const client = getClientWithAuth();
        const health = await client.health();

        spinner.stop();

        const statusColor = health.status === 'ok' ? chalk.green : chalk.red;
        console.log();
        console.log(`Status: ${statusColor(health.status)}`);
        console.log(`Version: ${health.version}`);
        console.log(`Uptime: ${health.uptime}s`);
      } catch (err) {
        spinner.stop();
        error(`Health check failed: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
    });

  // Status
  program
    .command('status')
    .description('Get API status')
    .action(async () => {
      const spinner = createSpinner('Fetching status...');
      spinner.start();

      try {
        const client = getClientWithAuth();
        const { status, version, uptime, database } = await client.status();

        spinner.stop();

        const statusColor = status === 'ok' ? chalk.green : chalk.red;
        console.log();
        console.log(`Status: ${statusColor(status)}`);
        console.log(`Version: ${version}`);
        console.log(`Uptime: ${uptime}s`);
        console.log();
        console.log('Database:');
        console.log(
          `  Connected: ${database === 'connected' ? chalk.green('Yes') : chalk.red('No')}`
        );
      } catch (err) {
        spinner.stop();
        error(`Status check failed: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
    });
}
