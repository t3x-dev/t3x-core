import type { Author, Provenance } from '../commit';
import type { SemanticContent, TreeNode } from '../semantic/types';
import type { YOp } from '../t3x-yops/types';

export interface DemoFlatNode {
  id: string;
  text: string;
}

export interface DemoWorkspaceFixture {
  id: string;
  project: {
    name: string;
    metadata: {
      is_demo: true;
      demo_fixture_id: string;
      demo_fixture_version: number;
      demo_kind: 'professional_workspace';
    };
  };
  source: {
    title: string;
    text: string;
  };
  replay: {
    label: string;
    yops: YOp[];
    trees: TreeNode[];
    relations: SemanticContent['relations'];
    draft_nodes: DemoFlatNode[];
  };
  commit: {
    message: string;
    author: Author;
    provenance: Provenance;
  };
}

function demoTrees(trees: TreeNode[]): TreeNode[] {
  return trees;
}

const PROMPT_REVIEW_TREES: TreeNode[] = demoTrees([
  {
    key: 'support_escalation_review',
    slots: {
      objective: 'tighten refund escalation behavior for a customer support assistant',
      audience: 'customer support team',
      rollout: 'pilot on Friday',
    },
    children: [
      {
        key: 'refund_policy',
        slots: {
          threshold: 'Refunds above $100 require manual review',
          required_evidence: ['order id', 'policy citation', 'refund amount'],
          forbidden_behavior: 'do not invent policy details',
        },
        children: [],
      },
      {
        key: 'tone_and_safety',
        slots: {
          tone: 'calm, precise, and policy-grounded',
          must_do: ['acknowledge the customer issue', 'ask for missing evidence before deciding'],
          avoid: ['guaranteeing outcomes', 'blaming the customer'],
        },
        children: [],
      },
      {
        key: 'open_risks',
        slots: {
          items: [
            'agents may skip the policy citation under time pressure',
            'refund threshold copy can drift across prompt versions',
          ],
          mitigation:
            'commit the reviewed prompt meaning and validate leaf outputs against constraints',
        },
        children: [],
      },
    ],
  },
]);

const PROMPT_REVIEW_RELATIONS: SemanticContent['relations'] = [
  {
    from: 'support_escalation_review/refund_policy',
    to: 'support_escalation_review/open_risks',
    type: 'conditions',
  },
];

const PROMPT_REVIEW_YOPS: YOp[] = [
  { define: { path: 'support_escalation_review' } },
  {
    populate: {
      path: 'support_escalation_review',
      values: {
        objective: 'tighten refund escalation behavior for a customer support assistant',
        audience: 'customer support team',
        rollout: 'pilot on Friday',
      },
    },
  },
  { define: { path: 'support_escalation_review/refund_policy' } },
  {
    populate: {
      path: 'support_escalation_review/refund_policy',
      values: {
        threshold: 'Refunds above $100 require manual review',
        required_evidence: ['order id', 'policy citation', 'refund amount'],
        forbidden_behavior: 'do not invent policy details',
      },
    },
  },
  { define: { path: 'support_escalation_review/tone_and_safety' } },
  {
    populate: {
      path: 'support_escalation_review/tone_and_safety',
      values: {
        tone: 'calm, precise, and policy-grounded',
        must_do: ['acknowledge the customer issue', 'ask for missing evidence before deciding'],
        avoid: ['guaranteeing outcomes', 'blaming the customer'],
      },
    },
  },
  { define: { path: 'support_escalation_review/open_risks' } },
  {
    populate: {
      path: 'support_escalation_review/open_risks',
      values: {
        items: [
          'agents may skip the policy citation under time pressure',
          'refund threshold copy can drift across prompt versions',
        ],
        mitigation:
          'commit the reviewed prompt meaning and validate leaf outputs against constraints',
      },
    },
  },
  {
    relate: {
      from: 'support_escalation_review/refund_policy',
      to: 'support_escalation_review/open_risks',
      type: 'conditions',
    },
  },
];

export const DEMO_WORKSPACE_FIXTURE: DemoWorkspaceFixture = {
  id: 'prompt_review',
  project: {
    name: 'Prompt Review',
    metadata: {
      is_demo: true,
      demo_fixture_id: 'prompt_review',
      demo_fixture_version: 1,
      demo_kind: 'professional_workspace',
    },
  },
  source: {
    title: 'Prompt review intake',
    text:
      'Support escalation review: tighten refund escalation behavior for a customer support assistant. ' +
      'Refunds above $100 require manual review. Replies must ask for order id, cite policy, and name the refund amount before deciding. ' +
      'Tone should be calm, precise, and policy-grounded. Do not invent policy details or guarantee outcomes. ' +
      'Open risks: agents may skip the policy citation under time pressure, and refund threshold copy can drift across prompt versions. Pilot on Friday with the customer support team.',
  },
  replay: {
    label: 'Fixture replay · no LLM call',
    yops: PROMPT_REVIEW_YOPS,
    trees: PROMPT_REVIEW_TREES,
    relations: PROMPT_REVIEW_RELATIONS,
    draft_nodes: [
      {
        id: 'ds_demo_refund_threshold',
        text: 'Refunds above $100 require manual review.',
      },
      {
        id: 'ds_demo_required_evidence',
        text: 'Replies must ask for order id, cite policy, and name the refund amount before deciding.',
      },
      {
        id: 'ds_demo_tone_safety',
        text: 'Tone should be calm, precise, and policy-grounded; do not invent policy details or guarantee outcomes.',
      },
      {
        id: 'ds_demo_open_risks',
        text: 'Open risks are skipped policy citations and refund threshold drift across prompt versions.',
      },
    ],
  },
  commit: {
    message: 'Seed prompt review demo workspace',
    author: { type: 'system', name: 'T3X fixture replay' },
    provenance: { method: 'fixture_replay', model: 'none' },
  },
};
