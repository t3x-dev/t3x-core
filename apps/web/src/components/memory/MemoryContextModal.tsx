'use client';

import { Brain, Loader2, MessageSquare, Pin } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { TurnBubble } from '@/components/source-context/TurnBubble';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useConversationsList } from '@/hooks/conversations/useConversationsList';
import { usePinsCrud } from '@/hooks/pins/usePinsCrud';
import { useTurnsList } from '@/hooks/shared/useTurnsList';
import { usePinsStore } from '@/store/pinsStore';
import type { Conversation, Turn } from '@/types/api';
import { cn } from '@/utils/cn';
import { glass } from '@/utils/theme';

// Selected item type for detail panel
type SelectedItem = { type: 'conversation'; id: string; data: Conversation } | null;

interface MemoryContextModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
}

export function MemoryContextModal({ open, onClose, projectId }: MemoryContextModalProps) {
  // Local state
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Detail panel state
  const [selectedItem, setSelectedItem] = useState<SelectedItem>(null);
  const [detailTurns, setDetailTurns] = useState<Turn[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Pin store
  const pins = usePinsStore((s) => s.pins);
  const isPinned = usePinsStore((s) => s.isPinned);
  const getPinByRef = usePinsStore((s) => s.getPinByRef);
  const { fetch: fetchPins, add: addPin, remove: removePin } = usePinsCrud();
  const { loadConversations } = useConversationsList();
  const { loadTurns } = useTurnsList();

  // Fetch data when modal opens
  useEffect(() => {
    if (!open || !projectId) return;

    // Reset state when modal opens
    setSelectedItem(null);
    setDetailTurns([]);

    // Fetch pins for project
    fetchPins(projectId);

    // Fetch conversations
    setLoadingConversations(true);
    loadConversations(projectId, 100, 0)
      .then((result) => setConversations(result.conversations))
      .catch(() => setConversations([]))
      .finally(() => setLoadingConversations(false));
  }, [open, projectId, fetchPins, loadConversations]);

  // Load conversation turns when a conversation is selected
  useEffect(() => {
    if (!selectedItem || selectedItem.type !== 'conversation') {
      setDetailTurns([]);
      return;
    }

    setLoadingDetail(true);
    loadTurns(projectId, selectedItem.id)
      .then((result) => setDetailTurns(result.turns))
      .catch(() => setDetailTurns([]))
      .finally(() => setLoadingDetail(false));
  }, [selectedItem, projectId, loadTurns]);

  // Count pinned items
  const pinnedConversations = useMemo(
    () => pins.filter((p) => p.type === 'conversation').length,
    [pins]
  );

  // Handle pin toggle (called when clicking checkbox)
  const handleTogglePin = async (e: React.MouseEvent, refId: string) => {
    e.stopPropagation(); // Prevent row selection
    setTogglingId(refId);
    try {
      const pinned = isPinned('conversation', refId);
      if (pinned) {
        const pin = getPinByRef('conversation', refId);
        if (pin) {
          await removePin(pin.id);
        }
      } else {
        await addPin(projectId, 'conversation', refId);
      }
    } finally {
      setTogglingId(null);
    }
  };

  // Handle row click (select item to show detail)
  const handleSelectConversation = (conv: Conversation) => {
    setSelectedItem({ type: 'conversation', id: conv.conversation_id, data: conv });
  };

  // Render detail panel content
  const renderDetailPanel = () => {
    if (!selectedItem) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-[var(--text-tertiary)]">
          <MessageSquare className="h-12 w-12 mb-3 opacity-30" />
          <p className="text-sm">Select an item to preview</p>
        </div>
      );
    }

    if (loadingDetail) {
      return (
        <div className="flex items-center justify-center h-full">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--text-tertiary)]" />
        </div>
      );
    }

    // Conversation detail
    if (selectedItem.type === 'conversation') {
      const conv = selectedItem.data;
      return (
        <div className="flex flex-col h-full min-h-0">
          <div className="shrink-0 px-4 py-3 border-b border-[var(--stroke-divider)]">
            <h3 className="font-medium text-sm truncate text-[var(--text-primary)]">
              {conv.title || 'Untitled Conversation'}
            </h3>
            <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
              {detailTurns.length} turns · {new Date(conv.created_at).toLocaleDateString()}
            </p>
          </div>
          <ScrollArea className="flex-1 min-h-0">
            <div className="p-[var(--space-group)] space-y-3">
              {detailTurns.length === 0 ? (
                <p className="text-sm text-[var(--text-tertiary)] text-center py-4">
                  No turns in this conversation
                </p>
              ) : (
                detailTurns.map((turn) => (
                  <TurnBubble
                    key={turn.turn_hash}
                    turn={{
                      turn_hash: turn.turn_hash,
                      role: turn.role,
                      content: turn.content,
                      created_at: turn.created_at,
                    }}
                    showTargetRing={false}
                  />
                ))
              )}
            </div>
          </ScrollArea>
        </div>
      );
    }

    return null;
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        className={cn(
          'w-[95vw] h-[90vh] max-w-none sm:max-w-none flex flex-col p-0 gap-0 rounded-2xl',
          glass.elevatedBase,
          glass.highlight
        )}
      >
        <DialogHeader className="shrink-0 px-6 pt-4 pb-2">
          <DialogTitle className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-primary" />
            Memory Context
          </DialogTitle>
          <DialogDescription className="text-xs">
            Select conversations to include in AI memory.
          </DialogDescription>
        </DialogHeader>

        {/* Summary */}
        <div className="shrink-0 flex items-center gap-3 py-1.5 px-3 mx-6 bg-[var(--hover-bg)] rounded-lg text-xs">
          <div className="flex items-center gap-1">
            <Pin className="h-3 w-3 text-[var(--status-warning)] fill-[var(--status-warning)]" />
            <span className="font-medium text-[var(--text-primary)]">{pinnedConversations}</span>
            <span className="text-[var(--text-tertiary)]">pinned</span>
          </div>
          <div className="h-3 w-px bg-[var(--stroke-divider)]" />
          <div className="flex items-center gap-1 text-[var(--text-tertiary)]">
            <MessageSquare className="h-3 w-3" />
            <span>{pinnedConversations} conversations</span>
          </div>
        </div>

        {/* Main content: Left-Right split */}
        <div className="flex flex-1 min-h-0 mt-2 border-t border-[var(--stroke-default)] overflow-hidden">
          {/* Left panel: List */}
          <div className="w-[320px] shrink-0 border-r border-[var(--stroke-default)] flex flex-col bg-[var(--surface-panel)]">
            <Tabs defaultValue="conversations" className="flex-1 min-h-0 flex flex-col">
              <TabsList className="w-full justify-start rounded-none border-b border-[var(--stroke-divider)] bg-transparent px-2 pt-2 h-auto">
                <TabsTrigger
                  value="conversations"
                  className="gap-1.5 rounded-none border-b-2 border-transparent data-[state=active]:border-[var(--accent-commit)] data-[state=active]:text-[var(--text-primary)] data-[state=active]:shadow-none text-[var(--text-tertiary)] text-xs px-3 py-2"
                >
                  <MessageSquare className="h-4 w-4" />
                  Conversations
                  {pinnedConversations > 0 && (
                    <span className="ml-1 px-1.5 py-0.5 text-xs border border-[var(--status-warning)]/40 text-[var(--status-warning)] bg-transparent rounded-full">
                      {pinnedConversations}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>

              {/* Conversations Tab */}
              <TabsContent value="conversations" className="flex-1 overflow-auto mt-0 p-2">
                {loadingConversations ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-[var(--text-tertiary)]" />
                  </div>
                ) : conversations.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-[var(--text-tertiary)]">
                    <MessageSquare className="h-8 w-8 mb-[var(--space-item)] opacity-50" />
                    <p className="text-sm">No conversations</p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {conversations.map((conv) => {
                      const pinned = isPinned('conversation', conv.conversation_id);
                      const isToggling = togglingId === conv.conversation_id;
                      const isSelected =
                        selectedItem?.type === 'conversation' &&
                        selectedItem.id === conv.conversation_id;
                      return (
                        <div
                          key={conv.conversation_id}
                          className={cn(
                            'flex items-center gap-2 p-2 rounded-lg border border-transparent transition-colors cursor-pointer hover:bg-[var(--hover-bg)]',
                            pinned && 'border-l-2 border-l-[var(--accent-branch)]',
                            isSelected && 'ring-2 ring-[var(--accent-commit)]/50'
                          )}
                          onClick={() => handleSelectConversation(conv)}
                        >
                          <div
                            onClick={(e) => handleTogglePin(e, conv.conversation_id)}
                            className="shrink-0"
                          >
                            <Checkbox
                              checked={pinned}
                              disabled={isToggling}
                              className={cn(
                                pinned &&
                                  'border-[var(--status-warning)] bg-[var(--status-warning)] text-[var(--on-status)]'
                              )}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-sm truncate">
                                {conv.title || 'Untitled'}
                              </span>
                              {pinned && (
                                <Pin className="h-3 w-3 text-[var(--status-warning)] fill-[var(--status-warning)] shrink-0" />
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-xs text-[var(--text-tertiary)]">
                              <span>{conv.turns_count || 0} turns</span>
                              <span>·</span>
                              <span>{new Date(conv.created_at).toLocaleDateString()}</span>
                            </div>
                          </div>
                          {isToggling && (
                            <Loader2 className="h-4 w-4 animate-spin text-[var(--text-tertiary)] shrink-0" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>

          {/* Right panel: Detail */}
          <div
            className={cn('flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden', glass.reading)}
          >
            {renderDetailPanel()}
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex justify-end px-6 py-3 border-t border-[var(--stroke-divider)]">
          <Button variant="outline" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
