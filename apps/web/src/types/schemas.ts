export type SchemaSaveState = {
  status: 'idle' | 'unsaved' | 'saving' | 'saved' | 'failed' | 'conflict';
  message?: string;
};
