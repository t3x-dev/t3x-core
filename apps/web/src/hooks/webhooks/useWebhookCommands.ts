import { useCallback } from 'react';
import {
  createWebhook as createWebhookInfra,
  deleteWebhook as deleteWebhookInfra,
  listWebhooks as listWebhooksInfra,
  renewWebhookSecret as renewWebhookSecretInfra,
  testWebhook as testWebhookInfra,
  updateWebhook as updateWebhookInfra,
} from '@/infrastructure';
import type {
  CreateWebhookInput,
  UpdateWebhookInput,
  WebhookData,
  WebhookWithSecret,
} from '@/types/api';

export function useWebhookCommands() {
  const listWebhooks = useCallback((projectId?: string): Promise<WebhookData[]> => {
    return listWebhooksInfra(projectId);
  }, []);

  const createWebhook = useCallback((input: CreateWebhookInput): Promise<WebhookWithSecret> => {
    return createWebhookInfra(input);
  }, []);

  const updateWebhook = useCallback(
    (id: string, input: UpdateWebhookInput): Promise<WebhookData> => {
      return updateWebhookInfra(id, input);
    },
    []
  );

  const deleteWebhook = useCallback((id: string): Promise<void> => {
    return deleteWebhookInfra(id);
  }, []);

  const renewWebhookSecret = useCallback((id: string): Promise<WebhookWithSecret> => {
    return renewWebhookSecretInfra(id);
  }, []);

  const testWebhook = useCallback((id: string): Promise<{ status: number; ok: boolean }> => {
    return testWebhookInfra(id);
  }, []);

  return {
    listWebhooks,
    createWebhook,
    updateWebhook,
    renewWebhookSecret,
    deleteWebhook,
    testWebhook,
  };
}
