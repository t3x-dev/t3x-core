import { Bot } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export function AgentAccessLink({ href }: { href: string }) {
  return (
    <Button asChild size="sm" variant="outline">
      <Link href={href} aria-label="Agent access" title="Agent access">
        <Bot aria-hidden="true" className="size-4" />
        <span data-wide-only>Agent access</span>
      </Link>
    </Button>
  );
}
