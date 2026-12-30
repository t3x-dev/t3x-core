import { describe, expect, it } from 'vitest';
import {
  CHAT_MATERIAL_SOURCE_MAX_SIZE_MB,
  CHAT_MATERIAL_SOURCE_TOO_LARGE_MESSAGE,
  LEGACY_DOC_UNSUPPORTED_MESSAGE,
  LEGACY_XLS_UNSUPPORTED_MESSAGE,
  unsupportedChatMaterialSourceMessage,
  unsupportedDocumentSourceMessage,
} from '@/components/import/documentAcceptTypes';

describe('document source accepted types', () => {
  it('rejects legacy Office formats before upload', () => {
    expect(
      unsupportedDocumentSourceMessage({ name: 'legacy.doc', type: 'application/msword' })
    ).toBe(LEGACY_DOC_UNSUPPORTED_MESSAGE);
    expect(
      unsupportedDocumentSourceMessage({
        name: 'legacy.xls',
        type: 'application/vnd.ms-excel',
      })
    ).toBe(LEGACY_XLS_UNSUPPORTED_MESSAGE);
    expect(
      unsupportedDocumentSourceMessage({
        name: 'browser-weird.csv',
        type: 'application/vnd.ms-excel',
      })
    ).toBeNull();
    expect(
      unsupportedDocumentSourceMessage({
        name: 'report.docx',
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
    ).toBeNull();
  });

  it('keeps shared document validation scoped to unsupported formats', () => {
    expect(
      unsupportedDocumentSourceMessage({
        name: 'oversized.txt',
        type: 'text/plain',
      })
    ).toBeNull();
  });

  it('rejects chat material files larger than the material limit before upload', () => {
    expect(
      unsupportedChatMaterialSourceMessage({
        name: 'oversized.txt',
        type: 'text/plain',
        size: 5 * 1024 * 1024 + 1,
      })
    ).toBe(CHAT_MATERIAL_SOURCE_TOO_LARGE_MESSAGE);
    expect(CHAT_MATERIAL_SOURCE_MAX_SIZE_MB).toBe(5);
  });
});
