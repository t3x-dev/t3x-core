import type { TreeNode } from '@t3x-dev/core';

export type DemoTreeNode = TreeNode;

const demoTrees = (trees: TreeNode[]): TreeNode[] => trees;

export const PROMPT_DIFF_DEMO = {
  name: 'Prompt version comparison',
  base: demoTrees([
    {
      key: 'assistant_prompt',
      slots: {
        role: 'customer support agent',
        tone: 'concise',
        escalation_rule: 'send refunds to manual review',
      },
      children: [
        {
          key: 'constraints',
          slots: {
            must: ['cite policy before giving a refund answer', 'ask for order id'],
            avoid: 'inventing policy details',
          },
          children: [],
        },
      ],
    },
  ]),
  target: demoTrees([
    {
      key: 'assistant_prompt',
      slots: {
        role: 'customer support agent',
        tone: 'calm and precise',
        escalation_rule: 'send refunds over $100 to manual review',
      },
      children: [
        {
          key: 'constraints',
          slots: {
            must: ['cite policy before giving a refund answer', 'ask for order id'],
            avoid: 'inventing policy details',
          },
          children: [],
        },
        {
          key: 'examples',
          slots: {
            good_reply: 'I can help, but first I need the order id and policy reference.',
          },
          children: [],
        },
      ],
    },
  ]),
};

export const MERGE_SEMANTIC_CHANGES_DEMO = {
  name: 'Merge semantic changes',
  base: demoTrees([
    {
      key: 'trip_plan',
      slots: {
        destination: 'Sydney',
        duration: 'three-day trip',
        focus: ['beaches', 'coastal walks', 'public transport'],
      },
      children: [
        {
          key: 'activities',
          slots: {
            pace: 'moderate',
            transport_style: 'public transit',
          },
          children: [
            {
              key: 'coastal_walk',
              slots: {
                name: 'Bondi to Coogee coastal walk',
                priority: 'must do',
                note: 'coastal scenery',
              },
              children: [],
            },
          ],
        },
        {
          key: 'transport',
          slots: {
            payment_methods: ['Opal', 'contactless payment'],
            modes: ['ferries', 'trains', 'buses'],
          },
          children: [],
        },
      ],
    },
  ]),
  source: demoTrees([
    {
      key: 'trip_plan',
      slots: {
        destination: 'Sydney and Hawaii',
        duration: 'three-day trip',
        focus: ['beaches', 'coastal walks', 'public transport'],
      },
      children: [
        {
          key: 'activities',
          slots: {
            pace: 'moderate',
            transport_style: 'public transit',
          },
          children: [
            {
              key: 'coastal_walk',
              slots: {
                name: 'Bondi to Coogee coastal walk',
                priority: 'must do',
                note: 'start at Bondi and stop for coffee in Coogee',
              },
              children: [],
            },
            {
              key: 'food_ideas',
              slots: {
                fresh: ['sushi', 'Mediterranean bowl', 'tacos with fresh toppings'],
                comforting: ['pizza', 'ramen'],
              },
              children: [],
            },
          ],
        },
        {
          key: 'transport',
          slots: {
            payment_methods: ['Opal', 'contactless payment'],
            modes: ['ferries', 'trains', 'buses'],
          },
          children: [],
        },
      ],
    },
  ]),
  target: demoTrees([
    {
      key: 'trip_plan',
      slots: {
        destination: 'Sydney and Tasmania',
        duration: 'three-day trip',
        focus: ['beaches', 'coastal walks', 'public transport'],
      },
      children: [
        {
          key: 'activities',
          slots: {
            pace: 'moderate',
            transport_style: 'public transit',
          },
          children: [
            {
              key: 'coastal_walk',
              slots: {
                name: 'Bondi to Coogee coastal walk',
                priority: 'optional morning',
                note: 'keep the walk if weather is clear',
              },
              children: [],
            },
            {
              key: 'weather_backup',
              slots: {
                plan: 'museum and cafe route',
                trigger: 'heavy rain',
              },
              children: [],
            },
          ],
        },
        {
          key: 'transport',
          slots: {
            payment_methods: ['Opal', 'contactless payment'],
            modes: ['ferries', 'trains', 'buses'],
          },
          children: [],
        },
      ],
    },
  ]),
};
