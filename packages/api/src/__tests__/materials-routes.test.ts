/**
 * Materials Routes Tests
 *
 * Document uploads create raw source materials, not conversations.
 */

import type { AnyDB } from '@t3x-dev/storage';
import { findConversationsByProject, insertProject } from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestDB, testData } from './setup';

// biome-ignore lint/suspicious/noExplicitAny: test response helper
type ApiResponse = any;

let mockDB: AnyDB;

vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import { materialsRoutes } from '../routes/materials.openapi';
import { pdfWithPages } from './fixtures/pdf';

describe('Materials Routes', () => {
  let cleanup: () => Promise<void>;
  let testProjectId: string;
  const app = new Hono();
  app.route('/', materialsRoutes);

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;

    const project = await insertProject(
      mockDB,
      testData.project({ name: 'Material Routes Project' })
    );
    testProjectId = project.projectId;
  });

  afterAll(async () => {
    await cleanup();
  });

  it('uploads a document as a project material without creating a conversation', async () => {
    const beforeConversations = await findConversationsByProject(mockDB, {
      projectId: testProjectId,
    });
    const form = new FormData();
    form.append(
      'file',
      new File(['Alpha source material for a launch plan.'], 'launch-notes.txt', {
        type: 'text/plain',
      })
    );

    const uploadRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: form,
    });
    expect(uploadRes.status).toBe(200);

    const uploaded: ApiResponse = await uploadRes.json();
    expect(uploaded.success).toBe(true);
    expect(uploaded.data).toEqual(
      expect.objectContaining({
        id: expect.stringMatching(/^mat_/),
        project_id: testProjectId,
        source_type: 'document',
        title: 'launch-notes.txt',
        filename: 'launch-notes.txt',
        mime_type: 'text/plain',
        content_excerpt: 'Alpha source material for a launch plan.',
      })
    );
    expect(uploaded.data.content_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(uploaded.data.token_estimate).toBeGreaterThan(0);

    const afterConversations = await findConversationsByProject(mockDB, {
      projectId: testProjectId,
    });
    expect(afterConversations).toHaveLength(beforeConversations.length);

    const listRes = await app.request(`/v1/projects/${testProjectId}/materials`);
    expect(listRes.status).toBe(200);

    const listed: ApiResponse = await listRes.json();
    expect(listed.success).toBe(true);
    expect(listed.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: uploaded.data.id,
          title: 'launch-notes.txt',
          filename: 'launch-notes.txt',
          content_excerpt: 'Alpha source material for a launch plan.',
        }),
      ])
    );

    const detailRes = await app.request(
      `/v1/projects/${testProjectId}/materials/${uploaded.data.id}`
    );
    expect(detailRes.status).toBe(200);

    const detail: ApiResponse = await detailRes.json();
    expect(detail.success).toBe(true);
    expect(detail.data).toEqual(
      expect.objectContaining({
        id: uploaded.data.id,
        content_text: 'Alpha source material for a launch plan.',
        segment_count: 1,
        page_count: null,
        parse_quality: expect.objectContaining({
          status: 'ready',
        }),
      })
    );
    expect(detail.data.segments[0]).toEqual(
      expect.objectContaining({
        id: `${uploaded.data.id}:seg_001`,
        label: 'Section 1',
        text: 'Alpha source material for a launch plan.',
      })
    );
  });

  it('stores a pasted image as a non-text material hidden from the material list', async () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('fake-png-body'),
    ]);
    const form = new FormData();
    form.append('file', new File([png], 'pasted.png', { type: 'image/png' }));

    const uploadRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: form,
    });
    expect(uploadRes.status).toBe(200);
    const uploaded: ApiResponse = await uploadRes.json();
    expect(uploaded.data).toEqual(
      expect.objectContaining({
        source_type: 'image',
        mime_type: 'image/png',
        content_excerpt: '',
      })
    );

    const listed: ApiResponse = await (
      await app.request(`/v1/projects/${testProjectId}/materials`)
    ).json();
    expect(listed.data).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: uploaded.data.id })])
    );

    const detail: ApiResponse = await (
      await app.request(`/v1/projects/${testProjectId}/materials/${uploaded.data.id}`)
    ).json();
    expect(detail.data.content_text).toBe(png.toString('base64'));
    expect(detail.data.segment_count).toBe(0);
  });

  it('rejects image types the providers cannot read', async () => {
    const form = new FormData();
    form.append('file', new File(['<svg/>'], 'icon.svg', { type: 'image/svg+xml' }));

    const uploadRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: form,
    });
    expect(uploadRes.status).toBe(400);
    const uploaded: ApiResponse = await uploadRes.json();
    expect(uploaded.error.message).toBe('Unsupported image. Use PNG, JPEG, GIF, or WebP.');
  });

  it('rejects document material files larger than 5MB', async () => {
    const form = new FormData();
    form.append(
      'file',
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'too-large.txt', {
        type: 'text/plain',
      })
    );

    const uploadRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: form,
    });

    expect(uploadRes.status).toBe(400);
    const uploaded: ApiResponse = await uploadRes.json();
    expect(uploaded.success).toBe(false);
    expect(uploaded.error).toEqual(
      expect.objectContaining({
        code: 'FILE_TOO_LARGE',
        message: 'File too large (max: 5MB)',
      })
    );
  });

  it('rejects document materials when no readable text is parsed', async () => {
    const form = new FormData();
    form.append('file', new File(['   \n\t  '], 'blank.txt', { type: 'text/plain' }));

    const uploadRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: form,
    });

    expect(uploadRes.status).toBe(400);
    const uploaded: ApiResponse = await uploadRes.json();
    expect(uploaded.success).toBe(false);
    expect(uploaded.error).toEqual(
      expect.objectContaining({
        code: 'MATERIAL_UPLOAD_FAILED',
        message: 'No readable text was extracted from this file.',
      })
    );
  });

  it('keeps a long file without pages and finds words anywhere in it', async () => {
    const form = new FormData();
    form.append(
      'file',
      new File([`${'Filler line.\n'.repeat(3_000)}The limit is 42.`], 'long.txt', {
        type: 'text/plain',
      })
    );

    const uploadRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: form,
    });

    expect(uploadRes.status).toBe(200);
    const { data }: ApiResponse = await uploadRes.json();
    expect(data.metadata.part_count).toBeGreaterThan(5);
    const base = `/v1/projects/${testProjectId}/materials/${data.id}`;
    const detail: ApiResponse = await (await app.request(base)).json();
    expect(detail.data.content_text.length).toBeLessThanOrEqual(20_000);
    expect(detail.data.page_count).toBeNull();
    const located = await app.request(`${base}/quote-location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quote: 'The limit is 42.' }),
    });
    expect((await located.json()).data).toMatchObject({ found: true, pages: [] });
  });

  it('does not return materials outside the requested project scope', async () => {
    const form = new FormData();
    form.append(
      'file',
      new File(['Scoped material.'], 'scoped.txt', {
        type: 'text/plain',
      })
    );

    const uploadRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: form,
    });
    expect(uploadRes.status).toBe(200);

    const uploaded: ApiResponse = await uploadRes.json();
    const detailRes = await app.request(`/v1/projects/proj_other/materials/${uploaded.data.id}`);

    expect(detailRes.status).toBe(404);
    const detail: ApiResponse = await detailRes.json();
    expect(detail.success).toBe(false);
    expect(detail.error.code).toBe('MATERIAL_NOT_FOUND');
  });

  it('archives a project material so it no longer appears in available material lists', async () => {
    const form = new FormData();
    form.append(
      'file',
      new File(['Archive this material.'], 'archive-me.txt', {
        type: 'text/plain',
      })
    );

    const uploadRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: form,
    });
    expect(uploadRes.status).toBe(200);

    const uploaded: ApiResponse = await uploadRes.json();
    const archiveRes = await app.request(
      `/v1/projects/${testProjectId}/materials/${uploaded.data.id}`,
      { method: 'DELETE' }
    );
    expect(archiveRes.status).toBe(200);

    const archived: ApiResponse = await archiveRes.json();
    expect(archived.success).toBe(true);
    expect(archived.data.archived_at).toEqual(expect.any(String));

    const listRes = await app.request(`/v1/projects/${testProjectId}/materials`);
    expect(listRes.status).toBe(200);

    const listed: ApiResponse = await listRes.json();
    expect(listed.data).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: uploaded.data.id })])
    );

    const detailRes = await app.request(
      `/v1/projects/${testProjectId}/materials/${uploaded.data.id}`
    );
    expect(detailRes.status).toBe(200);
    const detail: ApiResponse = await detailRes.json();
    expect(detail.data.id).toBe(uploaded.data.id);

    const restoreForm = new FormData();
    restoreForm.append(
      'file',
      new File(['Archive this material.'], 'archive-me.txt', {
        type: 'text/plain',
      })
    );
    const restoreRes = await app.request(`/v1/projects/${testProjectId}/materials/document`, {
      method: 'POST',
      body: restoreForm,
    });
    expect(restoreRes.status).toBe(200);

    const restored: ApiResponse = await restoreRes.json();
    expect(restored.data.id).toBe(uploaded.data.id);
    expect(restored.data.archived_at).toBeNull();

    const restoredListRes = await app.request(`/v1/projects/${testProjectId}/materials`);
    const restoredListed: ApiResponse = await restoredListRes.json();
    expect(restoredListed.data).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: uploaded.data.id })])
    );
  });

  describe('original files', () => {
    const base = () => `/v1/projects/${testProjectId}/materials`;
    async function upload(bytes: Buffer, name: string, type: string): Promise<ApiResponse> {
      const form = new FormData();
      form.append('file', new File([new Uint8Array(bytes)], name, { type }));
      const response = await app.request(`${base()}/document`, { method: 'POST', body: form });
      expect(response.status).toBe(200);
      return (await response.json()).data;
    }

    it('keeps a long PDF unchanged, with the text of every page', async () => {
      const line = (page: number) => `Page ${page}: ${'plain contract wording '.repeat(3)}`;
      const pages = Array.from({ length: 60 }, (_, i) => Array(8).fill(line(i + 1)));
      const bytes = pdfWithPages(pages);
      const { id } = await upload(bytes, 'Long “terms”.pdf', 'application/pdf');

      const detail = (await (await app.request(`${base()}/${id}`)).json()).data;
      expect(detail).toMatchObject({ page_count: 60, has_file: true });
      expect(detail.content_text.length).toBeLessThanOrEqual(20_000);
      expect(detail.parse_quality.message).toMatch(/^Chat reads pages 1 to \d+ of 60\./);

      const page = (await (await app.request(`${base()}/${id}/pages/57`)).json()).data;
      expect(page).toMatchObject({ page: 57, page_count: 60, readable: true });
      expect(page.text).toContain('Page 57:');
      expect((await app.request(`${base()}/${id}/pages/61`)).status).toBe(404);

      const file = await app.request(`${base()}/${id}/file`);
      expect(Buffer.from(await file.arrayBuffer()).equals(bytes)).toBe(true);
      expect(file.headers.get('content-type')).toBe('application/pdf');
      expect(file.headers.get('content-disposition')).toBe(
        "inline; filename*=UTF-8''Long%20%E2%80%9Cterms%E2%80%9D.pdf"
      );
      // The same file again is the same material.
      expect((await upload(bytes, 'copy.pdf', 'application/pdf')).id).toBe(id);
      expect((await app.request(`/v1/projects/proj_other/materials/${id}/file`)).status).toBe(404);
    });

    it('finds quoted words again without storing the text of the file', async () => {
      const filler = 'Ordinary words that make this page readable text for T3X.';
      const bytes = pdfWithPages([
        [filler, 'Shared line.', 'Runs over'],
        [filler, 'Pay in 45 days.', 'Shared line.'],
      ]);
      const { id } = await upload(bytes, 'fees.pdf', 'application/pdf');
      const locate = async (quote: string) => {
        const response = await app.request(`${base()}/${id}/quote-location`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ quote }),
        });
        return (await response.json()).data;
      };
      expect(await locate('Pay in 45 days.')).toEqual({
        material_id: id,
        name: 'fees.pdf',
        has_file: true,
        found: true,
        pages: [2],
        before: filler,
        after: 'Shared line.',
      });
      expect(await locate('Shared line.')).toMatchObject({ found: true, pages: [1, 2] });
      // The text around the words stays on their page, unless the words run on to the next one.
      expect(await locate('Shared line. Runs over')).not.toHaveProperty('after');
      expect(await locate('Runs over Ordinary words')).toMatchObject({
        pages: [1],
        after: 'that make this page readable text for T3X. Pay in 45 days. Shared line.',
      });
      expect(await locate('Pay in 54 days.')).toMatchObject({ found: false, pages: [] });

      const note = await upload(Buffer.from('Notes. Add undo. Thanks.'), 'n.txt', 'text/plain');
      const plain = await app.request(`${base()}/${note.id}/quote-location`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ quote: 'Add undo.' }),
      });
      expect((await plain.json()).data).toMatchObject({ found: true, pages: [], before: 'Notes.' });
    });

    it('never opens an uploaded web page in the browser', async () => {
      const html = Buffer.from('<p>Readable words</p><script>alert(1)</script>');
      const { id } = await upload(html, 'page.pdf', 'text/html');
      const file = await app.request(`${base()}/${id}/file`);
      expect(file.headers.get('content-type')).toBe('application/octet-stream');
      expect(file.headers.get('content-disposition')).toMatch(/^attachment;/);
      expect(file.headers.get('x-content-type-options')).toBe('nosniff');
    });
  });
});
