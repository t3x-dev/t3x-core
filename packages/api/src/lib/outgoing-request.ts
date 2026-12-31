import { assertPublicAddress, fetchPublicAddress, PrivateAddressError } from './public-address';

const DEFAULT_RESPONSE_BYTES = 64 * 1024;
const MAX_REDIRECTS = 3;

export class BlockedAddressError extends Error {
  constructor() {
    super('The address is private, reserved or cannot be found');
    this.name = 'BlockedAddressError';
  }
}

/** True when a person's URL is not a public web address. */
export async function isBlockedUrl(url: string): Promise<boolean> {
  try {
    await assertPublicAddress(url);
    return false;
  } catch {
    return true;
  }
}

/**
 * Request a URL that a person typed. The connection uses the address that was checked, a redirect
 * is returned and never followed, and at most `maxResponseBytes` of the answer are read.
 */
export async function fetchOutgoing(
  url: string,
  init: RequestInit = {},
  maxResponseBytes = DEFAULT_RESPONSE_BYTES
): Promise<Response> {
  try {
    return await fetchPublicAddress(url, init, { maxResponseBytes });
  } catch (error) {
    throw error instanceof PrivateAddressError ? new BlockedAddressError() : error;
  }
}

/** Request a page that a person typed and follow a few redirects. Every hop is checked again. */
export async function fetchOutgoingPage(
  url: string,
  init: RequestInit,
  maxResponseBytes: number
): Promise<Response> {
  let current = url;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const response = await fetchOutgoing(current, init, maxResponseBytes);
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) return response;
    current = new URL(location, current).href;
  }
  throw new Error(`Too many redirects (max: ${MAX_REDIRECTS})`);
}
