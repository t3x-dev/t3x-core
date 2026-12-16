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

/** Convert only sanitized in-panel references. Ordinary links retain Streamdown's safety dialog. */
function workspaceReferences() {
  function visit(node: MarkdownNode) {
    const href = node.properties?.href;
    if (node.tagName === 'a' && typeof href === 'string' && href.startsWith('#workspace-')) {
      node.tagName = 'button';
      node.properties = { type: 'button', 'data-workspace-reference': href };
    }
    node.children?.forEach(visit);
  }
  return visit;
}

const plugins = [...Object.values(defaultRehypePlugins), workspaceReferences];

export function WorkspaceMessageResponse({
  references,
  ...props
}: MessageResponseProps & { references?: boolean }) {
  return <MessageResponse {...props} rehypePlugins={references ? plugins : undefined} />;
}
