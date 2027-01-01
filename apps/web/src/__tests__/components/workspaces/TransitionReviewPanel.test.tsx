// @vitest-environment jsdom

import '@testing-library/jest-dom';
import type { TransitionViewV1 } from '@t3x-dev/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChangeDecisionPanel } from '@/components/workspaces/ChangeDecisionPanel';

const digest = (value: string) => `sha256:${value.repeat(64).slice(0, 64)}` as const;

function transitionView(): Extract<TransitionViewV1, { mode: 'transition' }> {
  return {
    schema: 't3x.dev/transition-view/v1',
    version: 1,
    mode: 'transition',
    change: {
      effect: { kind: 'effect', schema: 't3x/effect/v1', digest: digest('a') },
      base: { kind: 'state', schema: 't3x/state/v1', digest: digest('b') },
      result: { kind: 'state', schema: 't3x/state/v1', digest: digest('c') },
      driver: {
        protocol: 't3x.dev/yops',
        protocolVersion: '1',
        specDigest: digest('d'),
      },
      operations: [{ op: 'set', path: 'logger/level', value: 'INFO' }],
    },
    claims: {
      proposal: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('e') },
      actor: { kind: 'agent', id: 'agent:workspace' },
      intent: {
        mode: 'inferred',
        origin: 'inferred',
        value: 'Reduce device log volume',
        evidence: [],
      },
      rationale: {
        mode: 'authored',
        origin: 'actor_authored',
        value: 'Keep production logs concise.',
        evidence: [],
      },
    },
    checks: {
      objectIntegrity: 'verified',
      observationScope: { completeness: 'complete', sources: ['project-store'] },
      replay: {
        observation: 'observed',
        outcomes: ['verified'],
        runs: [],
        unsupportedProfiles: [],
      },
      validation: {
        observation: 'observed',
        outcomes: ['passed'],
        runs: [],
        unsupportedProfiles: [],
      },
      runner: {
        observation: 'observed',
        outcomes: ['passed'],
        runs: [],
        unsupportedProfiles: [],
      },
      humanConfirmation: { observation: 'no_statement_observed', runs: [] },
    },
    decision: {
      observation: 'supplied',
      statement: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('f') },
      actor: { kind: 'human', id: 'human:maintainer' },
      outcome: 'accepted',
      policy: {
        mode: 'evaluated',
        resource: {
          uri: 't3x://project/policies/default',
          mediaType: 'application/vnd.t3x.acceptance-policy+json',
          digest: digest('1'),
        },
      },
      considered: [],
      rationale: { mode: 'unspecified', origin: 'not_provided', evidence: [] },
      decidedAt: '2026-07-30T00:00:00.000Z',
    },
    history: {
      observation: 'committed',
      commit: {
        format: 'transition_v2',
        id: digest('2'),
        schema: 't3x/commit/v2',
        parents: [],
        recordedAt: '2026-07-30T00:00:00.000Z',
        result: {
          mode: 'state_descriptor',
          descriptor: { kind: 'state', schema: 't3x/state/v1', digest: digest('c') },
        },
        assurance: {
          mode: 'decision_bound',
          decision: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('f') },
        },
      },
    },
    capabilities: {
      accept: { disposition: 'not_applicable', reasons: [] },
      override: { disposition: 'not_applicable', reasons: [] },
      reject: { disposition: 'not_applicable', reasons: [] },
      commit: { disposition: 'not_applicable', reasons: [] },
      revert: {
        disposition: 'not_evaluated',
        reasons: [
          {
            code: 'REPOSITORY_AUTHORIZATION_REQUIRED',
            message: 'Revert requires a new reviewed change.',
          },
        ],
      },
    },
    audit: {
      effect: { kind: 'effect', schema: 't3x/effect/v1', digest: digest('a') },
      proposal: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('e') },
      statements: [
        {
          statement: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('3') },
          subjects: [{ kind: 'effect', schema: 't3x/effect/v1', digest: digest('a') }],
          predicateType: 't3x.dev/replay-verification/v1',
          claimedActor: { kind: 'service', id: 'service:replay' },
          issuerActor: { kind: 'service', id: 'service:replay' },
        },
      ],
      decision: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('f') },
      commit: { kind: 'commit', schema: 't3x/commit/v2', digest: digest('2') },
    },
  };
}

describe('Workspace Review decision layout', () => {
  it('keeps commit blockers, busy state and historical snapshots read-only', () => {
    const view = transitionView();
    view.decision = { observation: 'not_supplied' };
    view.history = { observation: 'not_committed' };
    view.capabilities.accept = { disposition: 'allowed', reasons: [] };
    const props = {
      view,
      branch: 'main',
      busy: false,
      onDecide: vi.fn(),
      overrideReason: '',
      onOverrideReasonChange: vi.fn(),
      reviewLayout: true,
    };
    const rendered = render(
      <ChangeDecisionPanel {...props} commitBlocker="Draft changed. Prepare a new Review." />
    );
    expect(screen.getByRole('button', { name: 'Commit' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Draft changed');
    expect(screen.getByRole('button', { name: 'Commit' })).toHaveAttribute(
      'data-variant',
      'canvas-outline'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Commit' }));
    expect(props.onDecide).not.toHaveBeenCalled();
    rendered.rerender(<ChangeDecisionPanel {...props} busy />);
    expect(screen.getByRole('button', { name: 'Commit' })).toBeDisabled();
    rendered.rerender(<ChangeDecisionPanel {...props} historical />);
    expect(screen.queryByRole('button', { name: 'Commit' })).toBeNull();
    rendered.rerender(<ChangeDecisionPanel {...props} />);
    const approve = screen.getByRole('button', { name: 'Commit' });
    expect(approve).toHaveAttribute('data-variant', 'commit');
    expect(approve).toHaveClass('bg-[var(--commit)]', 'text-[var(--on-accent)]');
    fireEvent.click(approve);
    expect(props.onDecide).toHaveBeenCalledWith('accepted');
  });

  it('shows rejection consequences before a keyboard decision, never offering writes to a read-only viewer', async () => {
    const view = transitionView();
    view.decision = { observation: 'not_supplied' };
    view.history = { observation: 'not_committed' };
    view.capabilities.reject = { disposition: 'allowed', reasons: [] };
    const props = {
      view,
      branch: 'main',
      busy: false,
      onDecide: vi.fn(),
      overrideReason: '',
      onOverrideReasonChange: vi.fn(),
      reviewLayout: true,
    };
    const rendered = render(<ChangeDecisionPanel {...props} readOnly />);
    expect(screen.getByText('Read-only review')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Commit' })).toBeNull();
    rendered.rerender(<ChangeDecisionPanel {...props} />);
    expect(screen.getByRole('button', { name: 'Commit' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });
  it('still requires an explicit reason for an allowed override', () => {
    const view = transitionView();
    view.decision = { observation: 'not_supplied' };
    view.history = { observation: 'not_committed' };
    view.capabilities.override = { disposition: 'allowed', reasons: [] };
    const props = {
      view,
      branch: 'main',
      busy: false,
      onDecide: vi.fn(),
      overrideReason: '',
      onOverrideReasonChange: vi.fn(),
      reviewLayout: true,
    };
    const rendered = render(<ChangeDecisionPanel {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Commit with override/i }));
    expect(props.onDecide).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Write a reason first');
    rendered.rerender(<ChangeDecisionPanel {...props} overrideReason="Reviewed exception" />);
    fireEvent.click(screen.getByRole('button', { name: /Commit with override/i }));
    expect(props.onDecide).toHaveBeenCalledWith('overridden', 'Reviewed exception');
  });
});
