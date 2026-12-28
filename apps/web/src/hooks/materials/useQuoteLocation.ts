'use client';

import { useEffect, useState } from 'react';
import { locateMaterialQuote, type QuoteLocation } from '@/infrastructure/materials';

/** Undefined while T3X reads the file, null when it could not. */
export function useQuoteLocation(
  projectId: string,
  materialId: string,
  quote: string
): QuoteLocation | null | undefined {
  const key = JSON.stringify([projectId, materialId, quote]);
  const [result, setResult] = useState<{ key: string; location: QuoteLocation | null }>();
  useEffect(() => {
    let active = true;
    locateMaterialQuote(projectId, materialId, quote)
      .catch(() => null)
      .then((location) => {
        if (active) setResult({ key, location });
      });
    return () => {
      active = false;
    };
  }, [key, projectId, materialId, quote]);
  return result?.key === key ? result.location : undefined;
}
