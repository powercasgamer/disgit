import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { Env } from '../src/env';
import worker from '../src/index';
import {
  AD_HOC_THREAD,
  RELEASES_THREAD,
  sign,
  WEBHOOK_A,
  WEBHOOK_C,
  withTargets,
} from './helpers';

const PING = JSON.stringify({
  zen: 'Keep it logically awesome.',
  hook: { type: 'Organization' },
  organization: { login: 'mizule' },
  sender: {
    login: 'powercas_gamer',
    html_url: 'https://github.com/powercasgamer',
    avatar_url: 'https://avatars.githubusercontent.com/u/1',
  },
});

const ENV: Env = withTargets(undefined, {
  GITHUB_WEBHOOK_SECRET: 'global-secret',
});

/** Discord calls the handler made, so tests can assert where an event landed. */
let sent: { url: string; body: string }[] = [];
let discordResponse: () => Response;
const realFetch = globalThis.fetch;

beforeEach(() => {
  sent = [];
  discordResponse = () => new Response('{}', { status: 200 });
  globalThis.fetch = (async (input: any, init: any) => {
    sent.push({ url: String(input), body: String(init?.body ?? '') });
    return discordResponse();
  }) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

async function post(
  path: string,
  options: {
    secret?: string;
    body?: string;
    event?: string;
    contentType?: string;
    signature?: string;
    env?: Env;
  } = {},
): Promise<Response> {
  const body = options.body ?? PING;
  const headers: Record<string, string> = {
    'content-type': options.contentType ?? 'application/json',
  };
  if (options.event !== '') {
    headers['X-GitHub-Event'] = options.event ?? 'ping';
  }
  const signature =
    options.signature ??
    (options.secret ? await sign(body, options.secret) : undefined);
  if (signature) {
    headers['X-Hub-Signature-256'] = signature;
  }

  return worker.fetch(
    new Request(`https://gh-webhooks.example${path}`, {
      method: 'POST',
      headers,
      body,
    }),
    options.env ?? ENV,
    {} as ExecutionContext,
  );
}

describe('health', () => {
  test('answers without touching the routing table', async () => {
    const response = await worker.fetch(
      new Request('https://gh-webhooks.example/health'),
      { TARGETS: '{oops' } as Env,
      {} as ExecutionContext,
    );
    expect(response.status).toBe(200);
  });
});

describe('signature enforcement', () => {
  test('a correctly signed request reaches Discord', async () => {
    const response = await post('/mizule', { secret: 'mizule-secret' });
    expect(response.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(WEBHOOK_A);
  });

  test('an unsigned request to a named target is rejected', async () => {
    const response = await post('/mizule');
    expect(response.status).toBe(401);
    expect(sent).toHaveLength(0);
  });

  test("another target's secret does not open this one", async () => {
    const response = await post('/mizule', { secret: 'sunny-secret' });
    expect(response.status).toBe(401);
    expect(sent).toHaveLength(0);
  });

  test('a tampered body is rejected', async () => {
    const signature = await sign(PING, 'mizule-secret');
    const response = await post('/mizule', {
      signature,
      body: PING.replace('logically awesome', 'not awesome'),
    });
    expect(response.status).toBe(401);
    expect(sent).toHaveLength(0);
  });

  test('the signature is checked before the payload is parsed', async () => {
    const response = await post('/mizule', { body: '{not json' });
    expect(response.status).toBe(401);
  });

  test('legacy paths are checked against the global secret', async () => {
    expect((await post('/111111111111111111/tok')).status).toBe(401);
    expect(
      (await post('/111111111111111111/tok', { secret: 'global-secret' }))
        .status,
    ).toBe(200);
  });

  test('legacy paths stay unverified when no global secret is set', async () => {
    const response = await post('/111111111111111111/tok', {
      env: withTargets(),
    });
    expect(response.status).toBe(200);
  });
});

describe('routing', () => {
  test('a named route posts into its thread', async () => {
    await post('/mizule/releases', { secret: 'mizule-secret' });
    expect(sent[0].url).toBe(`${WEBHOOK_A}?thread_id=${RELEASES_THREAD}`);
  });

  test('a snowflake segment posts into that thread', async () => {
    await post(`/mizule/${AD_HOC_THREAD}`, { secret: 'mizule-secret' });
    expect(sent[0].url).toBe(`${WEBHOOK_A}?thread_id=${AD_HOC_THREAD}`);
  });

  test('a named route can use its own webhook', async () => {
    await post('/mizule/ci', { secret: 'mizule-secret' });
    expect(sent[0].url).toBe(WEBHOOK_C);
  });

  test('the query on the incoming request is preserved', async () => {
    await post('/mizule/releases?wait=true', { secret: 'mizule-secret' });
    expect(sent[0].url).toBe(
      `${WEBHOOK_A}?wait=true&thread_id=${RELEASES_THREAD}`,
    );
  });

  test('an unknown target is a 404 and sends nothing', async () => {
    expect((await post('/nope', { secret: 'mizule-secret' })).status).toBe(404);
    expect(sent).toHaveLength(0);
  });
});

describe('payloads', () => {
  test('accepts a form-encoded payload', async () => {
    const body = `payload=${encodeURIComponent(PING)}`;
    const response = await post('/mizule', {
      body,
      secret: 'mizule-secret',
      contentType: 'application/x-www-form-urlencoded',
    });
    expect(response.status).toBe(200);
    expect(sent[0].body).toContain('hook ping received');
  });

  test('a form-encoded body with no payload field is a 400', async () => {
    const response = await post('/mizule', {
      body: 'nothing=here',
      secret: 'mizule-secret',
      contentType: 'application/x-www-form-urlencoded',
    });
    expect(response.status).toBe(400);
  });

  test('malformed JSON is a 400, not a 500', async () => {
    const body = '{not json';
    const response = await post('/mizule', {
      body,
      signature: await sign(body, 'mizule-secret'),
    });
    expect(response.status).toBe(400);
  });

  test('an unknown content type is a 400', async () => {
    const response = await post('/mizule', {
      secret: 'mizule-secret',
      contentType: 'text/plain',
    });
    expect(response.status).toBe(400);
  });

  test('a missing event header is a 400', async () => {
    const response = await post('/mizule', {
      secret: 'mizule-secret',
      event: '',
    });
    expect(response.status).toBe(400);
  });

  test('an ignored event is a no-op, not a send', async () => {
    const response = await post('/mizule', {
      secret: 'mizule-secret',
      env: withTargets(undefined, { IGNORED_PAYLOADS: 'ping' }),
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('Webhook NO-OP');
    expect(sent).toHaveLength(0);
  });

  test('an unsupported event is a no-op', async () => {
    const response = await post('/mizule', {
      secret: 'mizule-secret',
      event: 'label',
    });
    expect(response.status).toBe(200);
    expect(sent).toHaveLength(0);
  });
});

describe('failures', () => {
  test('a Discord error becomes a 502 carrying its message', async () => {
    discordResponse = () =>
      new Response(
        JSON.stringify({ message: 'Thread is archived', code: 50083 }),
        {
          status: 400,
        },
      );

    const response = await post('/mizule/releases', {
      secret: 'mizule-secret',
    });
    const text = await response.text();

    expect(response.status).toBe(502);
    expect(text).toContain('Thread is archived');
    expect(text).toContain('50083');
  });

  test('no response ever leaks a webhook token', async () => {
    discordResponse = () => new Response('nope', { status: 500 });
    const text = await (
      await post('/mizule', { secret: 'mizule-secret' })
    ).text();
    expect(text).not.toContain('tokenA');
  });

  test('a thrown error becomes a bare 500', async () => {
    globalThis.fetch = (() => {
      throw new Error('boom at src/index.ts:123');
    }) as unknown as typeof fetch;

    const response = await post('/mizule', { secret: 'mizule-secret' });
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).toBe('Internal Server Error');
  });
});

describe('diff viewer link', () => {
  const sender = {
    login: 'powercas_gamer',
    html_url: 'https://github.com/powercasgamer',
    avatar_url: 'https://avatars.githubusercontent.com/u/1',
  };
  const push = JSON.stringify({
    ref: 'refs/heads/main',
    forced: false,
    after: 'b'.repeat(40),
    compare: 'https://github.com/o/r/compare/aaaa...bbbb',
    repository: { name: 'r', full_name: 'o/r' },
    sender,
    commits: [
      {
        id: 'a'.repeat(40),
        url: 'https://github.com/o/r/commit/' + 'a'.repeat(40),
        message: 'first',
        author: { username: 'x' },
      },
      {
        id: 'b'.repeat(40),
        url: 'https://github.com/o/r/commit/' + 'b'.repeat(40),
        message: 'second',
        author: { username: 'x' },
      },
    ],
  });
  const pull = JSON.stringify({
    action: 'opened',
    pull_request: {
      number: 7,
      title: 'Add thing',
      html_url: 'https://github.com/o/r/pull/7',
      draft: false,
      body: 'body',
    },
    repository: { full_name: 'o/r' },
    sender,
  });

  function fields(): any[] {
    return JSON.parse(sent[0].body).embeds[0].fields;
  }

  test('is off by default', async () => {
    await post('/mizule', {
      secret: 'mizule-secret',
      event: 'push',
      body: push,
    });
    expect(fields()).toEqual([]);
  });

  test('links a push compare into the viewer', async () => {
    const response = await post('/mizule', {
      secret: 'mizule-secret',
      event: 'push',
      body: push,
      env: withTargets(undefined, { DIFF_VIEWER: 'true' }),
    });
    expect(response.status).toBe(200);
    expect(fields()[0].value).toContain(
      'https://diffs.dev/?github_url=' +
        encodeURIComponent('https://github.com/o/r/compare/aaaa...bbbb'),
    );
  });

  test('links a pull request into the viewer', async () => {
    await post('/mizule', {
      secret: 'mizule-secret',
      event: 'pull_request',
      body: pull,
      env: withTargets(undefined, { DIFF_VIEWER: 'true' }),
    });
    expect(fields()[0].value).toContain(
      encodeURIComponent('https://github.com/o/r/pull/7'),
    );
  });

  test('can be enabled for one route only', async () => {
    const env = withTargets({
      mizule: {
        webhook: WEBHOOK_A,
        secret: 'mizule-secret',
        routes: { code: { diffViewer: true } },
      },
    });
    await post('/mizule', {
      secret: 'mizule-secret',
      event: 'push',
      body: push,
      env,
    });
    expect(fields()).toEqual([]);

    sent = [];
    await post('/mizule/code', {
      secret: 'mizule-secret',
      event: 'push',
      body: push,
      env,
    });
    expect(fields()[0].name).toBe('Diff viewer');
  });
});
