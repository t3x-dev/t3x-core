import { T3xApiError } from '@t3x-dev/api-client';
import { findApiBranch } from './repository-location.js';
import { withTransitionApi } from './transition/index.js';
import type { ToolDef, ToolHandler } from './types.js';

export const proposePageDesignDef: ToolDef = {
  name: 't3x_propose_page_design',
  description: `Design the page a person shares for a repository. You write one HTML file with empty places, and T3X fills them from the committed version. Use it when the person asks for a page, a nicer page or a new look. A person has to approve the design before anyone else sees it. It then fits every later version, but a link that was already sent keeps showing the version it was made for.
Places: {{trip/people}} is one value, with ~1 for a slash inside a name. data-each="trip/stays" repeats its element for each item; inside it use {{.}}, {{./name}} and {{#}} for the number. data-if="trip/notes" keeps the element only while the field has a value. {{@project}} is the project name. Places only work in text, not in attributes.
{{trip/cost | number}} writes 195000 as 195,000. data-each also repeats over a group of named entries, so new entries show up by themselves, and data-sort="date" next to it orders them by a field, smallest first and entries without it last. Prefer it to writing entries out by hand, because those lists never grow. Inside, data-each="./steps" and data-if="./notes" work too. data-bar="budget/build of budget/total" makes an element that share of its parent's width, for charts that follow the values.
Rules: never type a value or a number yourself; headings and labels are yours to write. Inline SVG and CSS animation are fine. Put styles in one <style> element. Scripts, links, pictures, forms and outside files are refused, and so are url(), @import and quoted words in styles. Make it work on a phone.`,
  inputSchema: {
    type: 'object',
    properties: {
      repository: { type: 'string', description: 'Repository address, owner/name.' },
      ref: { type: 'string', description: 'Branch whose latest version fills it. Default main.' },
      html: { type: 'string', description: 'The whole design as one HTML file.' },
    },
    required: ['repository', 'html'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
};

const invalid = (message: string) => new T3xApiError('INVALID_ARGUMENT', message, 400);

export const proposePageDesignHandler: ToolHandler = async (args, options) =>
  withTransitionApi(async (client) => {
    const { repository, html } = args;
    const ref = args.ref ?? 'main';
    const address =
      typeof repository === 'string' ? repository.match(/^\/?([^/\s]+)\/([^/\s]+)$/) : null;
    if (!address || address.slice(1).some((part) => part === '.' || part === '..'))
      throw invalid('repository must be an owner/name address.');
    if (typeof ref !== 'string' || !ref.trim()) throw invalid('ref must be a branch name.');
    if (typeof html !== 'string' || !html.trim()) throw invalid('html must hold the design.');

    const { project_id: projectId } = await client.resolveRepository(address[1]!, address[2]!);
    const branch = await findApiBranch(
      client,
      projectId,
      ref,
      options?.skipMainBranchInitialization
    );
    if (!branch) throw new T3xApiError('BRANCH_NOT_FOUND', 'Branch not found.', 404);
    if (!branch.head_commit_hash)
      throw new T3xApiError(
        'NO_COMMITTED_VERSION',
        'This branch has no committed version yet, so there are no values to show.',
        409
      );
    const saved = await client.proposePageDesign(projectId, branch.head_commit_hash, html);
    const page = saved.share_url ?? saved.share_path;
    return {
      status: 'needs_approval',
      design_page: page && (ref === 'main' ? page : `${page}&branch=${encodeURIComponent(ref)}`),
      fields_not_shown: saved.not_shown,
      page_text: saved.text,
      project_id: projectId,
      next_step: `Show the ${saved.share_url ? 'link' : 'path on their T3X site'}. The person opens it to see the filled page and choose "Use this design". Name the fields that are not shown. Read page_text for mistakes, because you cannot see the page. It holds the latest committed version, so a change still in review is not on it. Once the design is in use, Share gives a public link that needs no account and always shows the version it was made for.`,
    };
  });
