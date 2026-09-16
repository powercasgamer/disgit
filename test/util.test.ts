import { describe, expect, test } from 'bun:test';
import { shortCommit, truncate, validateRequest } from '../src/util';
import { sign } from './helpers';

const BODY = JSON.stringify({ zen: 'Keep it logically awesome.' });
const SECRET = 'mizule-secret';

describe('validateRequest', () => {
  test('accepts a signature GitHub would have produced', async () => {
    expect(await validateRequest(BODY, await sign(BODY, SECRET), SECRET)).toBe(
      true,
    );
  });

  test('rejects a signature made with a different secret', async () => {
    const signature = await sign(BODY, 'sunny-secret');
    expect(await validateRequest(BODY, signature, SECRET)).toBe(false);
  });

  test('rejects a body that changed after signing', async () => {
    const signature = await sign(BODY, SECRET);
    expect(await validateRequest(`${BODY} `, signature, SECRET)).toBe(false);
  });

  test('rejects a missing header', async () => {
    expect(await validateRequest(BODY, null, SECRET)).toBe(false);
  });

  test('rejects a header with no sha256= prefix', async () => {
    const signature = await sign(BODY, SECRET);
    expect(
      await validateRequest(
        BODY,
        signature.substring('sha256='.length),
        SECRET,
      ),
    ).toBe(false);
  });

  test('rejects a non-hex digest', async () => {
    expect(
      await validateRequest(BODY, `sha256=${'z'.repeat(64)}`, SECRET),
    ).toBe(false);
  });

  test('rejects an odd-length digest', async () => {
    expect(await validateRequest(BODY, 'sha256=abc', SECRET)).toBe(false);
  });

  test('rejects a digest of the wrong length', async () => {
    expect(
      await validateRequest(BODY, `sha256=${'ab'.repeat(16)}`, SECRET),
    ).toBe(false);
  });

  test('rejects an empty digest', async () => {
    expect(await validateRequest(BODY, 'sha256=', SECRET)).toBe(false);
  });

  test('accepts an uppercase digest', async () => {
    const signature = await sign(BODY, SECRET);
    expect(
      await validateRequest(
        BODY,
        signature.toUpperCase().replace('SHA256=', 'sha256='),
        SECRET,
      ),
    ).toBe(true);
  });

  test('verifies the raw form-encoded body, not the payload inside it', async () => {
    const form = `payload=${encodeURIComponent(BODY)}`;
    expect(await validateRequest(form, await sign(form, SECRET), SECRET)).toBe(
      true,
    );
  });
});

describe('shortCommit', () => {
  test('takes the first seven characters', () => {
    expect(shortCommit('0123456789abcdef')).toBe('0123456');
  });
});

describe('truncate', () => {
  test('leaves a short string alone', () => {
    expect(truncate('hello', 255, false)).toBe('hello');
  });

  test('strips HTML comments', () => {
    expect(truncate('a<!-- hidden -->b', 255, false)).toBe('ab');
  });

  test('keeps the result within the limit', () => {
    expect(truncate('x'.repeat(500), 100, false)!.length).toBeLessThanOrEqual(
      100,
    );
  });

  test('converts details blocks to spoilers', () => {
    const result = truncate(
      '<details><summary>Logs</summary>boom</details>',
      255,
      false,
    );
    expect(result).toContain('**Logs**');
    expect(result).toContain('||boom||');
  });

  test('omits the spoiler body when details are hidden', () => {
    const result = truncate(
      '<details><summary>Logs</summary>boom</details>',
      255,
      true,
    );
    expect(result).toContain('**Logs**');
    expect(result).not.toContain('boom');
  });
});
