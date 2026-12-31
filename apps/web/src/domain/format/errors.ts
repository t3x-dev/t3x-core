const MISSING_RESOURCE_PATTERNS: Array<{
  label: string;
  patterns: RegExp[];
}> = [
  {
    label: 'project',
    patterns: [/\bPROJECT_NOT_FOUND\b/i, /\bproject(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'conversation',
    patterns: [/\bCONVERSATION_NOT_FOUND\b/i, /\bconversation(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'commit',
    patterns: [/\bCOMMIT_NOT_FOUND\b/i, /\bcommit(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'leaf',
    patterns: [/\bLEAF_NOT_FOUND\b/i, /\bleaf(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'source material',
    patterns: [/\bMATERIAL_NOT_FOUND\b/i, /\bmaterial(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'draft',
    patterns: [/\bDRAFT_NOT_FOUND\b/i, /\bdraft(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'merge',
    patterns: [/\bMERGE_NOT_FOUND\b/i, /\bmerge(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'template',
    patterns: [/\bTEMPLATE_NOT_FOUND\b/i, /\btemplate(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'comparison',
    patterns: [/\bCOMPARISON_NOT_FOUND\b/i, /\bcomparison(?:\s+\S+)?\s+not found\b/i],
  },
  {
    label: 'message',
    patterns: [/\bTURN_NOT_FOUND\b/i, /\bturn(?:\s+\S+)?\s+not found\b/i],
  },
];

function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  if (error == null) return '';
  return String(error);
}

export function rawCode(error: unknown): string | null {
  let current = error;
  const seen = new Set<object>();
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

function issueMessages(error: unknown): string[] {
  if (!error || typeof error !== 'object') return [];
  const details = (error as { details?: { issues?: unknown } }).details;
  if (!Array.isArray(details?.issues)) return [];
  return details.issues.flatMap((issue) => {
    if (!issue || typeof issue !== 'object') return [];
    const message = (issue as { message?: unknown }).message;
    return typeof message === 'string' && message.trim() ? [message.trim()] : [];
  });
}

function compact(message: string): string {
  return message.replace(/\s+/g, ' ').trim();
}

/** A fault inside T3X. Its message names no cause a person can act on. */
export function isServerFault(error: unknown): boolean {
  return (
    rawCode(error) === 'INTERNAL_ERROR' ||
    /^(internal server error|(http\s*)?500\b.*)$/i.test(compact(rawMessage(error)))
  );
}

export function formatUserFacingError(
  error: unknown,
  fallback = 'That did not work. Try again.'
): string {
  const message = compact(rawMessage(error));
  const code = rawCode(error);

  if (code === 'REF_HEAD_INTEGRITY_INVALID') {
    return "This repository's branch head cannot be verified as CommitV2. For a pre-cut local database, use a fresh database or reset local development data.";
  }

  if (code === 'PROVIDER_KEY_MISSING') {
    return 'No provider key is configured. Open Provider settings and connect OpenAI, Anthropic, or Google.';
  }

  if (code === 'AUTH_ERROR') {
    return 'Provider key was rejected. Open Provider settings, update or remove the key, then test it again.';
  }

  if (code === 'RATE_LIMITED') {
    if (/\b(provider|model|quota|hosted generation)\b/i.test(message)) {
      return 'Provider rate limit reached. Wait a moment or choose a different configured provider.';
    }
    return message || 'Too many requests. Wait a moment and try again.';
  }

  if (code === 'PROVIDER_UNAVAILABLE') {
    return 'Provider is unavailable. Try again later or choose another configured provider.';
  }

  if (code === 'PRIVATE_PROJECT_CAPACITY_EXHAUSTED') {
    return 'This workspace has reached its private and unlisted project capacity. Make another project public or choose a different workspace.';
  }

  if (code === 'PROJECT_CAPACITY_POLICY_UNAVAILABLE') {
    return 'Private project capacity is not available for this workspace right now.';
  }

  if (code === 'PROJECT_CAPACITY_ACCOUNT_REQUIRED') {
    return 'This workspace is not ready for private project capacity yet.';
  }

  if (!message || isServerFault(error)) return fallback;

  if (/\b(failed to fetch|networkerror|network request failed)\b/i.test(message)) {
    return 'Network request failed. Check your connection and try again.';
  }

  if (/\b(fetch failed|connect timeout)\b/i.test(message)) {
    return 'Could not reach the model provider. Check the network and API endpoint, then test again.';
  }

  if (/\b(api key not configured|no configured .*provider|provider key missing)\b/i.test(message)) {
    return 'No provider key is configured. Open Provider settings and connect OpenAI, Anthropic, or Google.';
  }

  if (
    /\b(unauthorized|authentication(?: failed|_error)?|invalid api key|invalid x-api-key|invalid key|forbidden)\b/i.test(
      message
    ) &&
    /\b(provider|api key|key)\b/i.test(message)
  ) {
    return 'Provider key was rejected. Open Provider settings, update or remove the key, then test it again.';
  }

  for (const resource of MISSING_RESOURCE_PATTERNS) {
    if (resource.patterns.some((pattern) => pattern.test(message))) {
      return `This ${resource.label} is no longer available.`;
    }
  }

  if (/^(?:HTTP\s*)?404\b/i.test(message) || /\b404\s+not found\b/i.test(message)) {
    return 'The requested resource is no longer available.';
  }

  const issues = issueMessages(error);
  if (issues.length > 0 && !issues.some((issue) => message.includes(issue))) {
    return `${message}: ${issues.slice(0, 3).join('; ')}`;
  }

  return message;
}
