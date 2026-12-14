import { describe, expect, test } from 'bun:test';
import { BoundEnv } from '../src/env';
import {
  env,
  TARGETS,
  WEBHOOK_A,
  WEBHOOK_S,
  withConfig,
  withTargets,
} from './helpers';

describe('TARGETS parsing', () => {
  test('accepts a valid table', () => {
    const bound = BoundEnv.fromEnv(withTargets());
    expect(bound.targetsError).toBeUndefined();
    expect(bound.getTarget('mizule')?.webhook).toBe(WEBHOOK_A);
  });

  test('is absent when TARGETS is unset', () => {
    const bound = BoundEnv.fromEnv(env());
    expect(bound.targetsError).toBeUndefined();
    expect(bound.targets.size).toBe(0);
  });

  test('looks targets up case-insensitively', () => {
    const bound = BoundEnv.fromEnv(withTargets());
    expect(bound.getTarget('MIZULE')?.webhook).toBe(WEBHOOK_A);
  });

  test('strips a query from a configured webhook', () => {
    const bound = BoundEnv.fromEnv(
      withTargets({ a: { webhook: `${WEBHOOK_A}?wait=true`, secret: 's' } }),
    );
    expect(bound.getTarget('a')?.webhook).toBe(WEBHOOK_A);
  });

  test('reports malformed JSON', () => {
    const bound = BoundEnv.fromEnv(env({ TARGETS: '{oops' }));
    expect(bound.targetsError).toStartWith('TARGETS is not valid JSON');
  });

  test('requires a secret on every target', () => {
    const bound = BoundEnv.fromEnv(withTargets({ a: { webhook: WEBHOOK_A } }));
    expect(bound.targetsError).toBe('TARGETS.a.secret: required');
  });

  test('requires a webhook on every target', () => {
    const bound = BoundEnv.fromEnv(withTargets({ a: { secret: 's' } }));
    expect(bound.targetsError).toContain('TARGETS.a.webhook: required');
  });

  test('rejects a non-Discord webhook', () => {
    const bound = BoundEnv.fromEnv(
      withTargets({ a: { webhook: 'https://evil.example/x', secret: 's' } }),
    );
    expect(bound.targetsError).toContain('TARGETS.a.webhook');
  });

  test('rejects an all-digit target name, which could shadow a webhook id', () => {
    const bound = BoundEnv.fromEnv(
      withTargets({ '123': { webhook: WEBHOOK_A, secret: 's' } }),
    );
    expect(bound.targetsError).toContain('all digits');
  });

  test('rejects an all-digit route name', () => {
    const bound = BoundEnv.fromEnv(
      withTargets({
        a: { webhook: WEBHOOK_A, secret: 's', routes: { '123': {} } },
      }),
    );
    expect(bound.targetsError).toContain('all digits');
  });

  test('rejects a threadId that is not a snowflake', () => {
    const bound = BoundEnv.fromEnv(
      withTargets({
        a: {
          webhook: WEBHOOK_A,
          secret: 's',
          routes: { r: { threadId: '7' } },
        },
      }),
    );
    expect(bound.targetsError).toContain('threadId');
  });

  test('rejects a wrongly typed filter', () => {
    const bound = BoundEnv.fromEnv(
      withTargets({
        a: { webhook: WEBHOOK_A, secret: 's', ignoredUsers: 'nope' },
      }),
    );
    expect(bound.targetsError).toContain('ignoredUsers');
  });

  test('reports every problem at once', () => {
    const bound = BoundEnv.fromEnv(
      withTargets({ a: {}, b: { webhook: 'nope', secret: '' } }),
    );
    expect(bound.targetsError).toContain('TARGETS.a.webhook');
    expect(bound.targetsError).toContain('TARGETS.b.webhook');
  });
});

describe('filters', () => {
  test('reads the documented regex variable', () => {
    const bound = BoundEnv.fromEnv(env({ IGNORED_BRANCHES_REGEX: '^wip/' }));
    expect(bound.isIgnoredBranch('wip/thing')).toBe(true);
    expect(bound.isIgnoredBranch('main')).toBe(false);
  });

  test('still honours the older misspelled variable', () => {
    const bound = BoundEnv.fromEnv(env({ IGNORED_BRANCH_REGEX: '^wip/' }));
    expect(bound.isIgnoredBranch('wip/thing')).toBe(true);
  });

  test('treats an empty regex as unset rather than matching everything', () => {
    const bound = BoundEnv.fromEnv(env({ IGNORED_BRANCHES_REGEX: '' }));
    expect(bound.isIgnoredBranch('main')).toBe(false);
  });

  test('trims comma separated lists', () => {
    const bound = BoundEnv.fromEnv(env({ IGNORED_USERS: 'a, b ,,c' }));
    expect(['a', 'b', 'c'].every(user => bound.isIgnoredUser(user))).toBe(true);
    expect(bound.isIgnoredUser('')).toBe(false);
  });

  test('ignores merge queue branches unless opted in', () => {
    expect(
      BoundEnv.fromEnv(env()).isIgnoredBranch('gh-readonly-queue/main/x'),
    ).toBe(true);
    expect(
      BoundEnv.fromEnv(
        env({ EXECUTE_MERGE_QUEUE_BRANCHES: 'true' }),
      ).isIgnoredBranch('gh-readonly-queue/main/x'),
    ).toBe(false);
  });

  test('derive overlays a config and inherits the rest', () => {
    const bound = BoundEnv.fromEnv(
      env({ IGNORED_USERS: 'global', IGNORED_CHECK_RUNS: 'Build' }),
    );
    const derived = bound.derive({ ignoredUsers: ['local'] });

    expect(derived.isIgnoredUser('local')).toBe(true);
    expect(derived.isIgnoredUser('global')).toBe(false);
    // Untouched by the overlay, so inherited.
    expect(derived.isIgnoredCheckRun('Build')).toBe(true);
    // The original is left alone.
    expect(bound.isIgnoredUser('global')).toBe(true);
  });

  test('derive applies layers left to right', () => {
    const bound = BoundEnv.fromEnv(env());
    const derived = bound.derive(
      { ignoredUsers: ['target'], hideDetailsBody: true },
      { ignoredUsers: ['route'] },
    );

    expect(derived.isIgnoredUser('route')).toBe(true);
    expect(derived.isIgnoredUser('target')).toBe(false);
    // Only set by the first layer, so it survives.
    expect(derived.hideDetailsBody).toBe(true);
  });

  test('derive ignores undefined layers', () => {
    const bound = BoundEnv.fromEnv(env({ IGNORED_USERS: 'global' }));
    expect(bound.derive(undefined, undefined).isIgnoredUser('global')).toBe(
      true,
    );
  });
});

describe('CONFIG document', () => {
  test('supplies the routing table', () => {
    const bound = BoundEnv.fromEnv(withConfig({ targets: TARGETS }));

    expect(bound.targetsError).toBeUndefined();
    expect(bound.getTarget('mizule')?.webhook).toBe(WEBHOOK_A);
    expect(bound.getTarget('sunny')?.secret).toBe('sunny-secret');
  });

  test('defaults feed the process-wide filters', () => {
    const bound = BoundEnv.fromEnv(
      withConfig({
        defaults: { ignoredUsers: ['bot'], ignoredBranchesRegex: '^wip/' },
      }),
    );

    expect(bound.isIgnoredUser('bot')).toBe(true);
    expect(bound.isIgnoredBranch('wip/thing')).toBe(true);
    expect(bound.isIgnoredBranch('main')).toBe(false);
  });

  test('defaults override the matching env var', () => {
    const bound = BoundEnv.fromEnv(
      withConfig(
        { defaults: { ignoredUsers: ['fromConfig'] } },
        {
          IGNORED_USERS: 'fromEnvVar',
        },
      ),
    );

    expect(bound.isIgnoredUser('fromConfig')).toBe(true);
    expect(bound.isIgnoredUser('fromEnvVar')).toBe(false);
  });

  test('env vars still apply where the config is silent', () => {
    const bound = BoundEnv.fromEnv(
      withConfig(
        { defaults: { ignoredUsers: ['bot'] } },
        {
          IGNORED_BRANCHES: 'legacy',
          HIDE_DETAILS_BODY: 'true',
        },
      ),
    );

    expect(bound.isIgnoredBranch('legacy')).toBe(true);
    expect(bound.hideDetailsBody).toBe(true);
  });

  test('githubWebhookSecret overrides the env var', () => {
    const bound = BoundEnv.fromEnv(
      withConfig(
        { githubWebhookSecret: 'fromConfig' },
        {
          GITHUB_WEBHOOK_SECRET: 'fromEnvVar',
        },
      ),
    );

    expect(bound.githubWebhookSecret).toBe('fromConfig');
  });

  test('TARGETS is ignored once CONFIG supplies targets', () => {
    const bound = BoundEnv.fromEnv(
      withConfig(
        { targets: { only: { webhook: WEBHOOK_S, secret: 's' } } },
        {
          TARGETS: JSON.stringify(TARGETS),
        },
      ),
    );

    expect(bound.getTarget('only')).toBeDefined();
    expect(bound.getTarget('mizule')).toBeUndefined();
  });

  test('TARGETS still applies when CONFIG omits targets', () => {
    const bound = BoundEnv.fromEnv(
      withConfig(
        { defaults: { ignoredUsers: ['bot'] } },
        {
          TARGETS: JSON.stringify(TARGETS),
        },
      ),
    );

    expect(bound.getTarget('mizule')?.webhook).toBe(WEBHOOK_A);
  });

  test('a broken TARGETS still reports when CONFIG omits targets', () => {
    const bound = BoundEnv.fromEnv(
      withConfig({ debugPaste: true }, { TARGETS: '{' }),
    );

    expect(bound.targetsError).toContain('TARGETS is not valid JSON');
  });

  test('malformed JSON reports against CONFIG', () => {
    const bound = BoundEnv.fromEnv(env({ CONFIG: '{' }));
    expect(bound.targetsError).toContain('CONFIG is not valid JSON');
  });

  test('a non-object CONFIG is rejected', () => {
    const bound = BoundEnv.fromEnv(env({ CONFIG: '[]' }));
    expect(bound.targetsError).toBe('CONFIG must be a JSON object');
  });

  test('target errors are labelled by their config path', () => {
    const bound = BoundEnv.fromEnv(
      withConfig({ targets: { broken: { webhook: WEBHOOK_A } } }),
    );

    expect(bound.targetsError).toContain('CONFIG.targets.broken.secret');
  });

  test('a secret in defaults is refused', () => {
    const bound = BoundEnv.fromEnv(
      withConfig({ defaults: { secret: 'global' } }),
    );

    expect(bound.targetsError).toContain('CONFIG.defaults.secret: not allowed');
  });

  test('a webhook in defaults is refused', () => {
    const bound = BoundEnv.fromEnv(
      withConfig({ defaults: { webhook: WEBHOOK_A } }),
    );

    expect(bound.targetsError).toContain(
      'CONFIG.defaults.webhook: not allowed',
    );
  });

  test('a wrongly typed scalar is reported', () => {
    const bound = BoundEnv.fromEnv(withConfig({ debugPaste: 'yes' }));
    expect(bound.targetsError).toContain(
      'CONFIG.debugPaste: expected a boolean',
    );
  });

  test('an empty CONFIG falls back to env vars entirely', () => {
    const bound = BoundEnv.fromEnv(
      env({ CONFIG: '  ', TARGETS: JSON.stringify(TARGETS) }),
    );

    expect(bound.targetsError).toBeUndefined();
    expect(bound.getTarget('mizule')).toBeDefined();
  });

  test('an unknown top-level key is rejected', () => {
    const bound = BoundEnv.fromEnv(withConfig({ target: TARGETS }));
    expect(bound.targetsProblems).toContain('CONFIG.target: unknown key');
  });

  test('an unknown key in a target or route is rejected', () => {
    const bound = BoundEnv.fromEnv(
      withConfig({
        targets: {
          a: {
            webhook: WEBHOOK_A,
            secret: 's',
            ignoredUser: ['x'],
            routes: { r: { routes: {} } },
          },
        },
      }),
    );
    expect(bound.targetsProblems).toContain(
      'CONFIG.targets.a.ignoredUser: unknown key',
    );
    expect(bound.targetsProblems).toContain(
      'CONFIG.targets.a.routes.r.routes: unknown key',
    );
  });

  test('problems are listed individually', () => {
    const bound = BoundEnv.fromEnv(
      withConfig({ debugPaste: 'a', awaitErrors: 'b' }),
    );
    expect(bound.targetsProblems).toHaveLength(2);
  });
});
