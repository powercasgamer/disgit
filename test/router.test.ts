import { describe, expect, test } from 'bun:test';
import { BoundEnv } from '../src/env';
import {
  buildExecuteUrl,
  isRouteError,
  resolveRoute,
  type ResolvedRoute,
} from '../src/router';
import {
  AD_HOC_THREAD,
  env,
  RELEASES_THREAD,
  WEBHOOK_A,
  WEBHOOK_C,
  withTargets,
} from './helpers';

const bound = BoundEnv.fromEnv(
  withTargets(undefined, {
    GITHUB_WEBHOOK_SECRET: 'global-secret',
    IGNORED_USERS: 'global-user',
  }),
);

/** Resolves a path, failing the test if it did not produce a route. */
function route(path: string, on: BoundEnv = bound): ResolvedRoute {
  const resolved = resolveRoute(path, on);
  if (isRouteError(resolved)) {
    throw new Error(`expected a route for ${path}, got ${resolved.status}`);
  }
  return resolved;
}

/** Resolves a path, failing the test if it produced a route. */
function status(path: string, on: BoundEnv = bound): number {
  const resolved = resolveRoute(path, on);
  if (!isRouteError(resolved)) {
    throw new Error(`expected an error for ${path}`);
  }
  return resolved.status;
}

describe('legacy paths', () => {
  test('routes to the webhook named in the path', () => {
    const resolved = route('/111111111111111111/sometoken');
    expect(resolved.webhookUrl).toBe(
      'https://discord.com/api/webhooks/111111111111111111/sometoken',
    );
    expect(resolved.threadId).toBeUndefined();
  });

  test('verifies against the global secret when one is set', () => {
    expect(route('/111111111111111111/sometoken').secret).toBe('global-secret');
  });

  test('stays unverified when no global secret is set', () => {
    const without = BoundEnv.fromEnv(env());
    expect(
      route('/111111111111111111/sometoken', without).secret,
    ).toBeUndefined();
  });

  test('keeps the token out of the label', () => {
    expect(route('/111111111111111111/sometoken').label).toBe(
      'webhook 111111111111111111',
    );
  });

  test('rejects an id with no token', () => {
    expect(status('/111111111111111111')).toBe(400);
  });
});

describe('named targets', () => {
  test('routes to the target webhook', () => {
    expect(route('/mizule').webhookUrl).toBe(WEBHOOK_A);
  });

  test('is case-insensitive', () => {
    expect(route('/MiZuLe').webhookUrl).toBe(WEBHOOK_A);
    expect(route('/mizule/RELEASES').threadId).toBe(RELEASES_THREAD);
  });

  test('requires the target secret', () => {
    expect(route('/mizule').secret).toBe('mizule-secret');
  });

  test('gives each target its own secret', () => {
    expect(route('/sunny').secret).toBe('sunny-secret');
  });

  test('applies the target overrides over the global defaults', () => {
    const resolved = route('/mizule');
    expect(resolved.env.isIgnoredUser('dependabot[bot]')).toBe(true);
    expect(resolved.env.isIgnoredUser('global-user')).toBe(false);
  });

  test('inherits global defaults where the target is silent', () => {
    expect(route('/sunny').env.isIgnoredUser('global-user')).toBe(true);
  });

  test('404s on an unknown target', () => {
    expect(status('/nope')).toBe(404);
  });

  test('404s on the root', () => {
    expect(status('/')).toBe(404);
  });

  test('500s rather than routing when TARGETS is broken', () => {
    const broken = BoundEnv.fromEnv(env({ TARGETS: '{oops' }));
    expect(status('/mizule', broken)).toBe(500);
  });

  test('a broken TARGETS does not break legacy paths', () => {
    const broken = BoundEnv.fromEnv(env({ TARGETS: '{oops' }));
    expect(route('/111111111111111111/sometoken', broken).webhookUrl).toContain(
      'sometoken',
    );
  });
});

describe('threads', () => {
  test('reads a snowflake second segment as a thread id', () => {
    const resolved = route(`/mizule/${AD_HOC_THREAD}`);
    expect(resolved.webhookUrl).toBe(WEBHOOK_A);
    expect(resolved.threadId).toBe(AD_HOC_THREAD);
  });

  test('a thread still requires the target secret', () => {
    expect(route(`/mizule/${AD_HOC_THREAD}`).secret).toBe('mizule-secret');
  });

  test('names the thread in the label', () => {
    expect(route(`/mizule/${AD_HOC_THREAD}`).label).toBe(
      `mizule/${AD_HOC_THREAD}`,
    );
  });
});

describe('named routes', () => {
  test('inherits the target webhook and adds the thread', () => {
    const resolved = route('/mizule/releases');
    expect(resolved.webhookUrl).toBe(WEBHOOK_A);
    expect(resolved.threadId).toBe(RELEASES_THREAD);
    expect(resolved.secret).toBe('mizule-secret');
  });

  test('can carry its own webhook', () => {
    const resolved = route('/mizule/ci');
    expect(resolved.webhookUrl).toBe(WEBHOOK_C);
    expect(resolved.threadId).toBeUndefined();
  });

  test('layers its filters over the target, which is over the global', () => {
    const resolved = route('/mizule/ci');
    expect(resolved.env.isIgnoredCheckRun('Codecov')).toBe(true);
    // From the target.
    expect(resolved.env.isIgnoredUser('dependabot[bot]')).toBe(true);
    // Overridden away by the target.
    expect(resolved.env.isIgnoredUser('global-user')).toBe(false);
  });

  test('404s on an unknown route', () => {
    expect(status('/mizule/nope')).toBe(404);
  });

  test('404s on a third segment', () => {
    expect(status('/mizule/releases/extra')).toBe(404);
  });
});

describe('buildExecuteUrl', () => {
  test('passes the incoming query through', () => {
    expect(
      buildExecuteUrl(route('/mizule'), new URLSearchParams('wait=true')),
    ).toBe(`${WEBHOOK_A}?wait=true`);
  });

  test('adds the thread alongside the query', () => {
    expect(
      buildExecuteUrl(
        route(`/mizule/${AD_HOC_THREAD}`),
        new URLSearchParams('wait=true'),
      ),
    ).toBe(`${WEBHOOK_A}?wait=true&thread_id=${AD_HOC_THREAD}`);
  });

  test('the route thread wins over a query thread', () => {
    expect(
      buildExecuteUrl(
        route('/mizule/releases'),
        new URLSearchParams('thread_id=000000000000000000'),
      ),
    ).toBe(`${WEBHOOK_A}?thread_id=${RELEASES_THREAD}`);
  });

  test('adds nothing when there is no thread or query', () => {
    expect(buildExecuteUrl(route('/mizule'), new URLSearchParams())).toBe(
      WEBHOOK_A,
    );
  });
});
