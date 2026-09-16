import { mdTruncate } from './md-truncate';

function convertDetailsToSpoilers(
  text: string,
  hideDetailsSummary: boolean,
): string {
  const detailsRegex =
    /<details[^>]*>\s*<summary[^>]*>(.*?)<\/summary>\s*(.*?)<\/details>/gis;

  return text.replace(detailsRegex, (_, summary: string, content: string) => {
    const cleanSummary = summary.trim().replace(/<[^>]*>/g, '');

    // Remove HTML tags but preserve Markdown formatting
    const cleanContent = content
      .trim()
      .replace(/<[^>]*>/g, '')
      // Normalize whitespace but preserve line breaks for code blocks
      .replace(/\n\s*\n/g, '\n')
      // Remove excessive whitespace but keep single spaces
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (cleanContent && !hideDetailsSummary) {
      return `**${cleanSummary}**:\n ||${cleanContent}||`;
    } else {
      return `**${cleanSummary}**`;
    }
  });
}

export function truncate(
  str: string,
  num: number,
  hideDetailsBody: boolean,
): string | null {
  if (str === null) {
    return null;
  }

  // Remove HTML comments
  str = str.replace(/<!--(?:.|\n|\r)*?-->[\n|\r]*/g, '');

  // Convert details/summary to Discord spoilers
  str = convertDetailsToSpoilers(str, hideDetailsBody);

  if (str.length <= num) {
    return str;
  }

  let trimNum = num;
  let truncatedStr = mdTruncate(str, { limit: trimNum, ellipsis: true });

  // mdTruncate counts content characters only (ignoring formatting markers) and
  // appends an ellipsis, so the resulting string can exceed `num`. Shrink the
  // limit until the actual rendered length fits within `num`.
  while (truncatedStr.length > num && trimNum > 0) {
    trimNum -= 10;
    truncatedStr = mdTruncate(str, { limit: trimNum, ellipsis: true });
  }

  return truncatedStr;
}

export function shortCommit(hash: string): string {
  return hash.substring(0, 7);
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Verifies GitHub's HMAC over the raw request body.
 *
 * The body must be passed as the exact text that was received: GitHub signs the
 * bytes on the wire, so anything re-serialized from a parsed payload will not
 * match.
 */
export async function validateRequest(
  body: string,
  signatureHeader: string | null,
  secret: string,
): Promise<boolean> {
  if (signatureHeader == null || !signatureHeader.startsWith('sha256=')) {
    return false;
  }

  const signature = hexToBytes(signatureHeader.substring('sha256='.length));
  if (signature == null || signature.length !== 32) {
    return false;
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    {
      name: 'HMAC',
      hash: 'SHA-256',
    },
    false,
    ['verify'],
  );

  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(body));
}

export type Sender = {
  login: string;
  html_url: string;
  avatar_url: string;
};
