import { defaultRehypePlugins } from 'streamdown';
import {
  MessageResponse,
  type MessageResponseProps,
} from '@/components/ai-elements/message-response';

interface MarkdownNode {
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: MarkdownNode[];
}

/**
 * Convert only sanitized in-panel references. Ordinary links retain Streamdown's safety dialog.
 * A reply that is still being written has no saved message to return to, so its references wait.
 */
function workspaceReferences({ live }: { live: boolean }) {
  function visit(node: MarkdownNode) {
    const href = node.properties?.href;
    if (node.tagName === 'a' && typeof href === 'string' && href.startsWith('#workspace-')) {
      node.tagName = live ? 'span' : 'button';
      node.properties = live ? {} : { type: 'button', 'data-workspace-reference': href };
    }
    node.children?.forEach(visit);
  }
  return visit;
}

type Plugins = NonNullable<MessageResponseProps['rehypePlugins']>;
const referencePlugins = (live: boolean): Plugins => [
  ...Object.values(defaultRehypePlugins),
  [workspaceReferences, { live }],
];
const saved = referencePlugins(false);
const streaming = referencePlugins(true);

export function WorkspaceMessageResponse({
  references,
  live,
  ...props
}: MessageResponseProps & { references?: boolean; live?: boolean }) {
  return (
    <MessageResponse
      {...props}
      rehypePlugins={references ? (live ? streaming : saved) : undefined}
    />
  );
}
