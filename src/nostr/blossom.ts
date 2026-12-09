import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { base64 } from '@scure/base';
import { signNostrEvent, type SignedNostrEvent, type UnsignedNostrEvent } from './crypto';
import { sanitizeHttpsUrl } from './relays';

export const BLOSSOM_SERVER_HOST = 'blossom.nostr.build';
export const BLOSSOM_UPLOAD_ENDPOINT = `https://${BLOSSOM_SERVER_HOST}/upload`;
export const BLOSSOM_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB safety cap (under nostr.build 20 MiB free limit)
export const BLOSSOM_AUTH_TTL_SECONDS = 300;

export const ALLOWED_BLOSSOM_IMAGE_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export type BlossomUploadPurpose = 'avatar' | 'banner';

export interface BlossomUploadResult {
  url: string;
  sha256: string;
  size: number;
  type: string;
  server: string;
}

export interface BlossomUploadParams {
  bytes: Uint8Array;
  mimeType: string;
  privkeyHex: string;
  purpose: BlossomUploadPurpose;
  nowSec?: number;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

export function buildBlossomUploadAuthEvent(
  sha256Hex: string,
  purpose: BlossomUploadPurpose,
  nowSec = Math.floor(Date.now() / 1000),
  serverHost = BLOSSOM_SERVER_HOST,
): UnsignedNostrEvent {
  const hash = sha256Hex.trim().toLowerCase();
  const expiration = String(nowSec + BLOSSOM_AUTH_TTL_SECONDS);
  return {
    created_at: nowSec,
    kind: 24242,
    content:
      purpose === 'banner'
        ? `Upload profile banner to ${serverHost}`
        : `Upload profile picture to ${serverHost}`,
    tags: [
      ['t', 'upload'],
      ['x', hash],
      ['expiration', expiration],
      ['server', serverHost],
    ],
  };
}

export function encodeBlossomAuthHeader(signedEvent: SignedNostrEvent): string {
  const jsonBytes = utf8ToBytes(JSON.stringify(signedEvent));
  return `Nostr ${base64.encode(jsonBytes)}`;
}

export function decodeBase64Bytes(b64: string): Uint8Array {
  const cleaned = b64.trim();
  if (!cleaned) {
    throw new Error('Empty file payload');
  }
  return base64.decode(cleaned);
}

/**
 * Signs a BUD-11 `kind:24242` authorization event and uploads raw image bytes
 * to `blossom.nostr.build` (`PUT /upload`, BUD-02).
 */
export async function uploadImageToBlossom({
  bytes,
  mimeType,
  privkeyHex,
  purpose,
  nowSec = Math.floor(Date.now() / 1000),
  endpoint = BLOSSOM_UPLOAD_ENDPOINT,
  fetchImpl = globalThis.fetch,
}: BlossomUploadParams): Promise<BlossomUploadResult> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new Error('Image file is empty');
  }
  if (bytes.byteLength > BLOSSOM_MAX_UPLOAD_BYTES) {
    throw new Error('Image exceeds the 10 MB upload limit');
  }

  const normalizedMime = mimeType.trim().toLowerCase();
  if (!ALLOWED_BLOSSOM_IMAGE_TYPES.has(normalizedMime)) {
    throw new Error('Only JPEG, PNG, WebP, and GIF images are supported');
  }

  if (typeof fetchImpl !== 'function') {
    throw new Error('Fetch API is unavailable in this environment');
  }

  const parsedEndpoint = new URL(endpoint);
  if (parsedEndpoint.protocol !== 'https:') {
    throw new Error('Blossom endpoint must use https://');
  }

  const sha256Hex = bytesToHex(sha256(bytes)).toLowerCase();
  const unsigned = buildBlossomUploadAuthEvent(sha256Hex, purpose, nowSec, parsedEndpoint.host);
  const signed = signNostrEvent(unsigned, privkeyHex);
  const authHeader = encodeBlossomAuthHeader(signed);

  // Copy into a standalone ArrayBuffer so BodyInit typing and fetch body handling are clean.
  const bodyBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(bodyBuffer).set(bytes);

  const response = await fetchImpl(parsedEndpoint.toString(), {
    method: 'PUT',
    headers: {
      Authorization: authHeader,
      'Content-Type': normalizedMime,
      'X-SHA-256': sha256Hex,
    },
    body: bodyBuffer,
  });

  if (!response.ok) {
    const xReason = response.headers.get('x-reason')?.trim();
    let detail = xReason || '';
    if (!detail) {
      try {
        const text = (await response.text()).trim();
        detail = text.slice(0, 180);
      } catch {
        // Ignore unread body on HTTP error.
      }
    }
    throw new Error(
      detail
        ? `Blossom upload failed (${response.status}): ${detail}`
        : `Blossom upload failed with status ${response.status}`,
    );
  }

  let descriptor: Record<string, unknown>;
  try {
    descriptor = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new Error('Blossom server returned an invalid JSON descriptor');
  }

  const uploadedUrl = sanitizeHttpsUrl(descriptor.url);
  if (!uploadedUrl) {
    throw new Error('Blossom server did not return a valid HTTPS URL');
  }

  return {
    url: uploadedUrl,
    sha256: typeof descriptor.sha256 === 'string' ? descriptor.sha256 : sha256Hex,
    size: typeof descriptor.size === 'number' ? descriptor.size : bytes.byteLength,
    type: typeof descriptor.type === 'string' ? descriptor.type : normalizedMime,
    server: parsedEndpoint.host,
  };
}
