import { describe, expect, it } from 'vitest';
import { DEMO_WORKSPACE_FIXTURE } from '../index';

describe('demo workspace fixture', () => {
  it('exports a professional no-key replay workspace from core', () => {
    expect(DEMO_WORKSPACE_FIXTURE.id).toBe('prompt_review');
    expect(DEMO_WORKSPACE_FIXTURE.project.name).toBe('Prompt Review');
    expect(DEMO_WORKSPACE_FIXTURE.project.metadata.is_demo).toBe(true);
    expect(DEMO_WORKSPACE_FIXTURE.project.metadata.demo_fixture_id).toBe('prompt_review');

    expect(DEMO_WORKSPACE_FIXTURE.source.title).toBe('Prompt review intake');
    expect(DEMO_WORKSPACE_FIXTURE.source.text).toContain('Support escalation review');

    expect(DEMO_WORKSPACE_FIXTURE.replay.label).toBe('Fixture replay · no LLM call');
    expect(DEMO_WORKSPACE_FIXTURE.replay.yops.length).toBeGreaterThan(3);
    expect(DEMO_WORKSPACE_FIXTURE.replay.trees[0]?.key).toBe('support_escalation_review');

    expect(DEMO_WORKSPACE_FIXTURE.commit.message).toBe('Seed prompt review demo workspace');
    expect(DEMO_WORKSPACE_FIXTURE.commit.provenance.method).toBe('fixture_replay');
  });
});
