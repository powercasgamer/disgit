import { describe, expect, test } from 'bun:test';
import { BoundEnv } from '../src/env';
import { env, WEBHOOK_A, withTargets } from './helpers';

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
