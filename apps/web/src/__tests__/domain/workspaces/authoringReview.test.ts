import { describe, expect, it } from 'vitest';
import { authoringReviewDocuments } from '@/domain/workspaces/authoringReview';

const current = {
  domain: 't3x.dev/semantic-content',
  version: 1,
  content: {
    trees: [
      {
        key: 'prd',
        slots: {},
        children: [
          {
            key: 'requirements',
            slots: {},
            children: [{ key: 'weather', slots: { title: '天气为晴天' }, children: [] }],
          },
        ],
      },
    ],
    relations: [],
  },
};

describe('authoringReview', () => {
  it('projects ordinary YAML documents', () => {
    const raw = { prd: { experiments: { owner: 'Alice', hypothesis: 'Keep this evidence' } } };
    expect(authoringReviewDocuments({ base: {}, current: raw })?.current).toEqual({
      trees: [
        {
          key: 'prd',
          slots: {},
          children: [{ key: 'experiments', slots: raw.prd.experiments, children: [] }],
        },
      ],
      relations: [],
    });
    expect(
      authoringReviewDocuments({
        base: {},
        current: { domain: 't3x.dev/semantic-content', content: {} },
      })
    ).toBeNull();
  });

  it('reads unmarked saved trees against the empty Base', () => {
    const raw = { content: { trees: current.content.trees } };
    const documents = authoringReviewDocuments({ base: {}, current: raw });
    expect(documents?.current).toEqual(current.content);
    expect(documents?.baseline.trees).toEqual([]);
    expect(raw.content).not.toHaveProperty('relations');
  });

  it('preserves ordinary YAML with a similar trees key and other data', () => {
    const raw = { content: { trees: current.content.trees, notes: 'Keep this data' } };
    const documents = authoringReviewDocuments({ base: {}, current: raw });
    expect(documents?.current.trees[0]).toMatchObject({ key: 'content' });
    expect(JSON.stringify(documents?.current)).toContain('Keep this data');
  });

  it('keeps a missing or unreadable Before distinct from an empty Base', () => {
    expect(authoringReviewDocuments({ current })).toBeNull();
    expect(authoringReviewDocuments({ base: null, current })).toBeNull();
  });
});
