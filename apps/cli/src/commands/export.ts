/**
 * Export Commands
 */

import * as fs from 'node:fs';
import type { Command } from 'commander';
import { createSpinner, error, getClientWithAuth, success } from '../utils.js';

export function registerExportCommands(program: Command): void {
  const exp = program.command('export').alias('x').description('Export project data');

  exp
    .command('project')
    .description('Export a project as one .t3x file, to import it in another T3X')
    .requiredOption('-p, --project <id>', 'Project ID')
    .option('-o, --output <file>', 'Output file path')
    .action(async (options) => {
      const spinner = createSpinner('Exporting project...');
      spinner.start();

      try {
        const blob = await getClientWithAuth().exportProject(options.project);
        const outputFile = options.output || `${options.project}.t3x`;
        fs.writeFileSync(outputFile, Buffer.from(await blob.arrayBuffer()));
        spinner.stop();
        success(`Exported to ${outputFile}`);
      } catch (err) {
        spinner.stop();
        error(`Failed to export project: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
    });
}
