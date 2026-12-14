/**
 * Validates a config file without deploying it. A bad `CONFIG` only surfaces as
 * a 500 on the first webhook otherwise, which is a slow way to find a typo.
 *
 *   bun run config:check [path]   (default: disgit.config.json)
 */
import { BoundEnv } from '../src/env';

const path = process.argv[2] ?? 'disgit.config.json';

const file = Bun.file(path);
if (!(await file.exists())) {
  console.error(`${path}: no such file`);
  process.exit(2);
}

const text = await file.text();
const env = BoundEnv.fromEnv({ CONFIG: text });

if (env.targetsProblems.length > 0) {
  console.error(`${path} is invalid:`);
  for (const problem of env.targetsProblems) {
    console.error(`  - ${problem}`);
  }
  process.exit(1);
}

const names = [...env.targets.keys()].sort();
console.log(`${path}: ok, ${names.length} target(s)`);
for (const name of names) {
  const target = env.targets.get(name)!;
  const routes = Object.keys(target.routes ?? {}).sort();
  console.log(`  /${name}${routes.length ? ` (${routes.join(', ')})` : ''}`);
}

// Cloudflare caps a single secret/var at about 5 KB; `wrangler secret put`
// would fail on a larger CONFIG only at deploy time.
const bytes = new TextEncoder().encode(text).length;
if (bytes > 4096) {
  console.warn(
    `warning: ${bytes} bytes; Cloudflare limits one secret to about 5 KB (check current limits)`,
  );
}
