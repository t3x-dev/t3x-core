/**
 * Writes one documentation page for each rule, from the same guide that the Schema page opens.
 *
 *   pnpm --filter @t3x-dev/yschema build
 *   node packages/yschema/scripts/write-rule-docs.mjs <t3x-docs>/docs/build/rules
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ruleDocGroups, ruleDocs, shortYaml } from '../dist/docs.mjs';
import { SCHEMA_FORMATS } from '../dist/index.mjs';

const folder = process.argv[2];
if (!folder) throw new Error('Name the folder for the pages.');
mkdirSync(folder, { recursive: true });

const yaml = (value) => `\`\`\`yaml\n${shortYaml(value)}\n\`\`\``;
/** Values stand below the section that they are in. */
const values = (tree) =>
  `\`\`\`yaml\n${Object.entries(tree)
    .map(([name, inside]) =>
      Object.keys(inside).length ? `${name}:\n${shortYaml(inside, 76, 2)}` : `${name}: {}`
    )
    .join('\n')}\n\`\`\``;
const source =
  '{/* Written by packages/yschema/scripts/write-rule-docs.mjs in t3x-core. Change the guide there. */}';

const basic = {
  string: ['Text', 'See Kyoto'],
  number: ['Number', '12.5'],
  integer: ['Whole number', '4'],
  boolean: ['Yes or no', 'true'],
  array: ['List', '[Kyoto, Nara]'],
  object: ['Group', '{ name: Sora Inn }'],
  null: ['Empty', 'null'],
};
const typeTables = [
  '## Basic types',
  '',
  '| Name | `type` | Example |',
  '| --- | --- | --- |',
  ...Object.entries(basic).map(
    ([type, [name, example]]) => `| ${name} | \`${type}\` | \`${example}\` |`
  ),
  '',
  '## Checked formats',
  '',
  'These are text with `type: string` and a `format`.',
  '',
  '| Name | `format` | Example |',
  '| --- | --- | --- |',
  ...Object.entries(SCHEMA_FORMATS).map(
    ([format, { label, example }]) => `| ${label} | \`${format}\` | \`${example}\` |`
  ),
  '',
];

const docs = Object.entries(ruleDocs);
docs.forEach(([key, doc], index) => {
  const { name, slug, word, says, example, details } = doc;
  // The same values on both sides: the rule looks at something else.
  const beside = JSON.stringify(example.fits) === JSON.stringify(example.breaks);
  writeFileSync(
    join(folder, `${slug}.mdx`),
    [
      '---',
      `slug: /schemas/rules/${slug}`,
      `title: ${name}`,
      `description: ${JSON.stringify(says)}`,
      `sidebar_position: ${index + 1}`,
      '---',
      '',
      source,
      '',
      says,
      '',
      '| In a schema | For |',
      '| --- | --- |',
      `| \`${word}\` | ${doc.for} |`,
      '',
      '## Example',
      '',
      yaml(example.schema),
      '',
      ...(beside
        ? ['With these values, it depends on what stands beside them:', '', values(example.fits[0])]
        : [
            'This fits:',
            '',
            ...example.fits.flatMap((tree) => [values(tree), '']),
            'This does not fit:',
            '',
            ...example.breaks.flatMap((tree) => [values(tree), '']),
          ]),
      ...(beside ? [''] : []),
      example.because,
      '',
      '## Good to know',
      '',
      ...details.map((line) => `- ${line}`),
      '',
      ...(key === 'type' ? typeTables : []),
      '## Add it in T3X',
      '',
      key === 'type'
        ? 'Open **Schema**, choose **Edit**, open a field and choose its type.'
        : key === 'required' || key === 'expected'
          ? 'Open **Schema**, choose **Edit**, open the field and tick **Required**. Then choose whether a missing value stops a commit or only warns.'
          : key === 'mode'
            ? 'Open **Schema**, choose **Edit** and open a section. The choice is at the top of its card.'
            : key === 'items'
              ? 'The Schema page shows this rule. To change it, choose **Edit** and then **Edit as YAML**.'
              : key === 'own_function' || key === 'required_relation'
                ? 'Open **Schema**, choose **Edit** and open the **Rules** tab.'
                : `Open **Schema**, choose **Edit**, open the ${key === 'repeated' ? 'section' : 'field'} and choose **Add rule**.`,
      '',
    ].join('\n')
  );
});

const cards = ruleDocGroups.flatMap(({ group, name }) => [
  `## ${name}`,
  '',
  '<div className="doors rules">',
  ...docs
    .filter(([, doc]) => doc.group === group)
    .map(
      ([, { slug, name: rule, says }]) =>
        `  <Link to="/schemas/rules/${slug}"><b>${rule}</b><span>${says}</span></Link>`
    ),
  '</div>',
  '',
]);
writeFileSync(
  // Beside the folder, so the list of pages in the folder holds only rules.
  `${folder.replace(/\/$/, '')}.mdx`,
  [
    '---',
    'slug: /schemas/rules',
    'title: All rules',
    'description: Every rule that a schema can have, with an example of each.',
    '---',
    '',
    "import Link from '@docusaurus/Link';",
    '',
    source,
    '',
    `T3X has ${docs.length} rules. Each one has one name, and it looks the same everywhere: the name, then its value, such as **Allowed values: to_book, booked**.`,
    '',
    ...cards,
  ].join('\n')
);
