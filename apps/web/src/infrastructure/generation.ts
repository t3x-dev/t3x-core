/**
 * Repository-facing Generation capability.
 *
 * The compatibility wire paths remain `/v1/chat*`; this object is the neutral
 * application boundary consumed by Workspaces and other repository surfaces.
 */

import { type Citation, chat } from './chat';
export type GenerationCitation = Citation;

export const generationApi = Object.freeze({
  complete: chat,
});
