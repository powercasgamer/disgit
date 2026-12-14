import type { Env } from '../src/env';

export const WEBHOOK_A =
  'https://discord.com/api/webhooks/111111111111111111/tokenA';
export const WEBHOOK_C =
  'https://discord.com/api/webhooks/333333333333333333/tokenC';
export const WEBHOOK_S =
  'https://discord.com/api/webhooks/444444444444444444/tokenS';

export const RELEASES_THREAD = '222222222222222222';
export const AD_HOC_THREAD = '999999999999999999';

/** A routing table exercising inheritance, threads and per-route webhooks. */
export const TARGETS = {
  // Deliberately mixed-case: lookups are case-insensitive.
  Mizule: {
    webhook: WEBHOOK_A,
    secret: 'mizule-secret',
    ignoredUsers: ['dependabot[bot]'],
    routes: {
      releases: { threadId: RELEASES_THREAD },
      ci: { webhook: WEBHOOK_C, ignoredCheckRuns: ['Codecov'] },
    },
  },
  sunny: { webhook: WEBHOOK_S, secret: 'sunny-secret' },
};

export function env(overrides: Partial<Env> = {}): Env {
  return { ...overrides } as Env;
}

export function withTargets(
  targets: unknown = TARGETS,
  overrides: Partial<Env> = {},
): Env {
  return env({ TARGETS: JSON.stringify(targets), ...overrides });
}

/** Signs a body the way GitHub does, for X-Hub-Signature-256. */
export async function sign(body: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(body)),
  );
  const hex = [...signature]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
  return `sha256=${hex}`;
}

/** Builds an env carrying a whole config document in CONFIG. */
export function withConfig(config: unknown, overrides: Partial<Env> = {}): Env {
  return env({ CONFIG: JSON.stringify(config), ...overrides });
}
