import { readdirSync, readFileSync } from 'node:fs';
import { API_KEY_PRINCIPAL_KINDS, TRANSITION_SCOPES } from '@t3x-dev/core';
import { expect, it } from 'vitest';
import { PRINCIPAL_KINDS, SCOPES } from '../credential-context';

it('lists the same credential kinds and scopes as Core', () => {
  expect(PRINCIPAL_KINDS).toEqual(API_KEY_PRINCIPAL_KINDS);
  expect(SCOPES).toEqual(TRANSITION_SCOPES);
});

it('uses Core for types only, so web pages do not load the engine with the client', () => {
  const source = new URL('../', import.meta.url);
  const loadsCore = readdirSync(source)
    .filter((file) => file.endsWith('.ts'))
    .filter((file) =>
      /(?:^|\n)(?:import|export) (?!type )[^;]*from '@t3x-dev\//.test(
        readFileSync(new URL(file, source), 'utf8')
      )
    );
  expect(loadsCore).toEqual([]);
});
