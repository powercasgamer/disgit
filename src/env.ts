/**
 * Raw environment from Workers
 */
export interface Env {
  IGNORED_BRANCHES_REGEX?: string;
  /** Misspelling kept working for compatibility with older configs. */
  IGNORED_BRANCH_REGEX?: string;
  IGNORED_BRANCHES?: string;
  IGNORED_USERS?: string;
  IGNORED_PAYLOADS?: string;
  IGNORED_CHECK_RUNS?: string;

  GITHUB_WEBHOOK_SECRET?: string;
  TARGETS?: string;
  /**
   * A whole config document as JSON, equivalent to every other var here.
   * Workers have no filesystem, so a config *file* reaches the worker by
   * being loaded into this binding at deploy time. See the README.
   */
  CONFIG?: string;

  DEBUG_PASTE?: string;
  AWAIT_ERRORS?: string;
  EXECUTE_MERGE_QUEUE_BRANCHES?: string;
  HIDE_DETAILS_BODY?: string;
  DIFF_VIEWER?: string;
}

/**
 * Filtering options, overridable per target and per route.
 */
export interface RouteConfig {
  webhook?: string;
  secret?: string;
  threadId?: string;
  ignoredBranchesRegex?: string;
  ignoredBranches?: string[];
  ignoredUsers?: string[];
  ignoredPayloads?: string[];
  ignoredCheckRuns?: string[];
  executeMergeQueueBranches?: boolean;
  hideDetailsBody?: boolean;
  /** Add an "Open in diffs.dev" link to push and pull request embeds. */
  diffViewer?: boolean;
}

/**
 * A named target from `TARGETS`. Unlike a route, the webhook and secret are
 * mandatory: a named URL is guessable, so the signature is the only thing
 * standing between the public internet and the channel.
 */
export interface TargetConfig extends RouteConfig {
  webhook: string;
  secret: string;
  routes?: Record<string, RouteConfig>;
}

interface Filters {
  ignoredBranchPattern?: RegExp;
  ignoredBranches: string[];
  ignoredUsers: string[];
  ignoredPayloads: string[];
  ignoredCheckRuns: string[];
  executeMergeQueueBranches: boolean;
  hideDetailsBody: boolean;
  diffViewer: boolean;
}

interface BaseEnv {
  githubWebhookSecret?: string;
  debugPaste: boolean;
  awaitErrors: boolean;
  targets: ReadonlyMap<string, TargetConfig>;
  targetsError?: string;
  targetsProblems: string[];
}

/** Target and route names. Must not be mistakable for a snowflake. */
const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

const ROUTE_KEYS: ReadonlySet<string> = new Set([
  'webhook',
  'secret',
  'threadId',
  'ignoredBranchesRegex',
  'ignoredBranches',
  'ignoredUsers',
  'ignoredPayloads',
  'ignoredCheckRuns',
  'executeMergeQueueBranches',
  'hideDetailsBody',
  'diffViewer',
]);
const TARGET_KEYS: ReadonlySet<string> = new Set([...ROUTE_KEYS, 'routes']);
const CONFIG_KEYS: ReadonlySet<string> = new Set([
  'githubWebhookSecret',
  'debugPaste',
  'awaitErrors',
  'defaults',
  'targets',
]);

function bool(value: string | undefined): boolean {
  return value === 'true' || value === '1';
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map(entry => entry.trim())
    .filter(entry => entry.length > 0);
}

/**
 * `new RegExp("")` matches every string, which would silently drop every event,
 * so an empty pattern is treated as unset rather than as "match everything".
 */
function pattern(value: string | undefined): RegExp | undefined {
  return value ? new RegExp(value) : undefined;
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every(entry => typeof entry === 'string')
  );
}

/**
 * Validates one target or route entry, returning the problems found rather than
 * throwing, so a single bad entry reports alongside the rest.
 */
function validateRouteConfig(
  path: string,
  raw: any,
  errors: string[],
  requireWebhook: boolean,
): RouteConfig {
  const config: RouteConfig = {};

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    errors.push(`${path}: expected an object`);
    return config;
  }

  // A misspelt key would otherwise be dropped silently and the filter it was
  // meant to set would never apply.
  const allowed = requireWebhook ? TARGET_KEYS : ROUTE_KEYS;
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) {
      errors.push(`${path}.${key}: unknown key`);
    }
  }

  if (raw.webhook !== undefined) {
    if (typeof raw.webhook !== 'string') {
      errors.push(`${path}.webhook: expected a string`);
    } else if (!isDiscordWebhook(raw.webhook)) {
      errors.push(
        `${path}.webhook: expected a https://discord.com/api/webhooks/<id>/<token> URL`,
      );
    } else {
      // Drop any query the operator pasted along; the thread is our business.
      const url = new URL(raw.webhook);
      config.webhook = `${url.origin}${url.pathname}`;
    }
  } else if (requireWebhook) {
    errors.push(`${path}.webhook: required`);
  }

  if (raw.secret !== undefined) {
    if (typeof raw.secret !== 'string' || raw.secret.length === 0) {
      errors.push(`${path}.secret: expected a non-empty string`);
    } else {
      config.secret = raw.secret;
    }
  }

  if (raw.threadId !== undefined) {
    const threadId = String(raw.threadId);
    if (!isSnowflake(threadId)) {
      errors.push(`${path}.threadId: expected a Discord snowflake`);
    } else {
      config.threadId = threadId;
    }
  }

  if (raw.ignoredBranchesRegex !== undefined) {
    if (typeof raw.ignoredBranchesRegex !== 'string') {
      errors.push(`${path}.ignoredBranchesRegex: expected a string`);
    } else {
      try {
        pattern(raw.ignoredBranchesRegex);
        config.ignoredBranchesRegex = raw.ignoredBranchesRegex;
      } catch {
        errors.push(`${path}.ignoredBranchesRegex: not a valid regex`);
      }
    }
  }

  for (const key of [
    'ignoredBranches',
    'ignoredUsers',
    'ignoredPayloads',
    'ignoredCheckRuns',
  ] as const) {
    if (raw[key] === undefined) {
      continue;
    }
    if (!isStringArray(raw[key])) {
      errors.push(`${path}.${key}: expected an array of strings`);
    } else {
      config[key] = raw[key];
    }
  }

  for (const key of [
    'executeMergeQueueBranches',
    'hideDetailsBody',
    'diffViewer',
  ] as const) {
    if (raw[key] === undefined) {
      continue;
    }
    if (typeof raw[key] !== 'boolean') {
      errors.push(`${path}.${key}: expected a boolean`);
    } else {
      config[key] = raw[key];
    }
  }

  return config;
}

export function isSnowflake(value: string): boolean {
  return /^\d{17,20}$/.test(value);
}

function isDiscordWebhook(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    (url.hostname === 'discord.com' ||
      url.hostname === 'discordapp.com' ||
      url.hostname.endsWith('.discord.com')) &&
    /^\/api(\/v\d+)?\/webhooks\/\d{17,20}\/[\w-]+$/.test(url.pathname)
  );
}

function parseTargets(
  raw: string | undefined,
  label = 'TARGETS',
): {
  targets: Map<string, TargetConfig>;
  problems: string[];
} {
  if (!raw || raw.trim().length === 0) {
    return { targets: new Map(), problems: [] };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch (error: any) {
    return {
      targets: new Map(),
      problems: [`${label} is not valid JSON: ${error.message}`],
    };
  }

  return parseTargetsObject(parsed, label);
}

function parseTargetsObject(
  parsed: any,
  label: string,
): {
  targets: Map<string, TargetConfig>;
  problems: string[];
} {
  const targets = new Map<string, TargetConfig>();
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { targets, problems: [`${label} must be a JSON object`] };
  }

  const errors: string[] = [];
  for (const [rawName, rawTarget] of Object.entries<any>(parsed)) {
    const name = rawName.toLowerCase();
    if (!NAME_PATTERN.test(name) || /^\d+$/.test(name)) {
      errors.push(
        `${label}.${rawName}: name must match ${NAME_PATTERN} and must not be all digits`,
      );
      continue;
    }
    if (targets.has(name)) {
      errors.push(`${label}.${rawName}: duplicate name (names are lowercased)`);
      continue;
    }

    const config = validateRouteConfig(
      `${label}.${rawName}`,
      rawTarget,
      errors,
      true,
    );
    if (!config.secret) {
      errors.push(`${label}.${rawName}.secret: required`);
    }

    const routes: Record<string, RouteConfig> = {};
    if (rawTarget?.routes !== undefined) {
      if (
        typeof rawTarget.routes !== 'object' ||
        rawTarget.routes === null ||
        Array.isArray(rawTarget.routes)
      ) {
        errors.push(`${label}.${rawName}.routes: expected an object`);
      } else {
        for (const [rawRoute, rawConfig] of Object.entries<any>(
          rawTarget.routes,
        )) {
          const route = rawRoute.toLowerCase();
          if (!NAME_PATTERN.test(route) || /^\d+$/.test(route)) {
            errors.push(
              `${label}.${rawName}.routes.${rawRoute}: name must match ${NAME_PATTERN} and must not be all digits`,
            );
            continue;
          }
          routes[route] = validateRouteConfig(
            `${label}.${rawName}.routes.${rawRoute}`,
            rawConfig,
            errors,
            false,
          );
        }
      }
    }

    targets.set(name, {
      ...config,
      webhook: config.webhook!,
      secret: config.secret!,
      routes,
    });
  }

  return { targets, problems: errors };
}

/**
 * The shape of a config file, as an alternative to setting a dozen env vars.
 * Every field is optional and overrides the matching env var when present.
 */
export interface FileConfig {
  githubWebhookSecret?: string;
  debugPaste?: boolean;
  awaitErrors?: boolean;
  /** Process-wide filter defaults, inherited by every target and route. */
  defaults?: RouteConfig;
  targets?: Record<string, TargetConfig>;
}

interface ParsedConfig {
  githubWebhookSecret?: string;
  debugPaste?: boolean;
  awaitErrors?: boolean;
  defaults?: RouteConfig;
  targets?: Map<string, TargetConfig>;
}

/**
 * Parses the `CONFIG` document. Like {@link parseTargets} this collects every
 * problem instead of throwing on the first, so one typo does not hide the rest.
 */
function parseConfig(raw: string | undefined): {
  config: ParsedConfig;
  problems: string[];
} {
  if (!raw || raw.trim().length === 0) {
    return { config: {}, problems: [] };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch (error: any) {
    return {
      config: {},
      problems: [`CONFIG is not valid JSON: ${error.message}`],
    };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { config: {}, problems: ['CONFIG must be a JSON object'] };
  }

  const config: ParsedConfig = {};
  const errors: string[] = [];

  for (const key of Object.keys(parsed)) {
    if (!CONFIG_KEYS.has(key)) {
      errors.push(`CONFIG.${key}: unknown key`);
    }
  }

  if (parsed.githubWebhookSecret !== undefined) {
    if (
      typeof parsed.githubWebhookSecret !== 'string' ||
      parsed.githubWebhookSecret.length === 0
    ) {
      errors.push('CONFIG.githubWebhookSecret: expected a non-empty string');
    } else {
      config.githubWebhookSecret = parsed.githubWebhookSecret;
    }
  }

  for (const key of ['debugPaste', 'awaitErrors'] as const) {
    if (parsed[key] === undefined) {
      continue;
    }
    if (typeof parsed[key] !== 'boolean') {
      errors.push(`CONFIG.${key}: expected a boolean`);
    } else {
      config[key] = parsed[key];
    }
  }

  if (parsed.defaults !== undefined) {
    // A webhook or secret here would apply to every target at once, which is
    // exactly the cross-org leak per-target secrets exist to prevent.
    for (const key of ['webhook', 'secret', 'threadId'] as const) {
      if (parsed.defaults?.[key] !== undefined) {
        errors.push(`CONFIG.defaults.${key}: not allowed, set it per target`);
      }
    }
    config.defaults = validateRouteConfig(
      'CONFIG.defaults',
      parsed.defaults,
      errors,
      false,
    );
  }

  if (parsed.targets !== undefined) {
    const { targets, problems } = parseTargetsObject(
      parsed.targets,
      'CONFIG.targets',
    );
    config.targets = targets;
    errors.push(...problems);
  }

  return { config, problems: errors };
}

/**
 * Parsed environment
 */
export class BoundEnv {
  readonly githubWebhookSecret?: string;
  readonly debugPaste: boolean;
  readonly awaitErrors: boolean;
  readonly targets: ReadonlyMap<string, TargetConfig>;
  readonly targetsError?: string;
  /** Every config problem found, one entry each. `targetsError` is these joined. */
  readonly targetsProblems: string[];
  readonly hideDetailsBody: boolean;
  readonly diffViewer: boolean;
  private readonly base: BaseEnv;
  private readonly filters: Filters;

  private constructor(base: BaseEnv, filters: Filters) {
    this.base = base;
    this.filters = filters;
    this.githubWebhookSecret = base.githubWebhookSecret;
    this.debugPaste = base.debugPaste;
    this.awaitErrors = base.awaitErrors;
    this.targets = base.targets;
    this.targetsError = base.targetsError;
    this.targetsProblems = base.targetsProblems;
    this.hideDetailsBody = filters.hideDetailsBody;
    this.diffViewer = filters.diffViewer;
  }

  /**
   * Builds the environment from the raw bindings. `CONFIG` is a whole config
   * document and wins over the individual vars wherever it sets something;
   * anything it omits still falls back to them, so the two can be mixed.
   */
  static fromEnv(env: Env): BoundEnv {
    const { config, problems: configProblems } = parseConfig(env.CONFIG);

    // Only consult TARGETS when CONFIG did not supply a routing table, so the
    // two can never half-merge into a table nobody wrote.
    const fromFile = config.targets;
    if (fromFile && env.TARGETS && env.TARGETS.trim().length > 0) {
      console.warn('Ignoring TARGETS: CONFIG supplies a "targets" table');
    }
    const fromVar = fromFile ? undefined : parseTargets(env.TARGETS);
    const targets = fromFile ?? fromVar!.targets;
    // CONFIG problems take precedence; a broken TARGETS is only reported when
    // CONFIG itself is clean, as before.
    const problems =
      configProblems.length > 0 ? configProblems : (fromVar?.problems ?? []);

    const base = new BoundEnv(
      {
        githubWebhookSecret:
          config.githubWebhookSecret ??
          (env.GITHUB_WEBHOOK_SECRET || undefined),
        debugPaste: config.debugPaste ?? bool(env.DEBUG_PASTE),
        awaitErrors: config.awaitErrors ?? bool(env.AWAIT_ERRORS),
        targets,
        targetsError: problems.length > 0 ? problems.join('; ') : undefined,
        targetsProblems: problems,
      },
      {
        ignoredBranchPattern: pattern(
          env.IGNORED_BRANCHES_REGEX || env.IGNORED_BRANCH_REGEX,
        ),
        ignoredBranches: list(env.IGNORED_BRANCHES),
        ignoredUsers: list(env.IGNORED_USERS),
        ignoredPayloads: list(env.IGNORED_PAYLOADS),
        ignoredCheckRuns: list(env.IGNORED_CHECK_RUNS),
        executeMergeQueueBranches: bool(env.EXECUTE_MERGE_QUEUE_BRANCHES),
        hideDetailsBody: bool(env.HIDE_DETAILS_BODY),
        diffViewer: bool(env.DIFF_VIEWER),
      },
    );

    return config.defaults ? base.derive(config.defaults) : base;
  }

  /**
   * Layers target and route overrides onto the process-wide defaults. Anything
   * a layer leaves unset is inherited.
   */
  derive(...configs: (RouteConfig | undefined)[]): BoundEnv {
    let filters = this.filters;
    for (const config of configs) {
      if (!config) {
        continue;
      }
      filters = {
        ignoredBranchPattern:
          config.ignoredBranchesRegex !== undefined ?
            pattern(config.ignoredBranchesRegex)
          : filters.ignoredBranchPattern,
        ignoredBranches: config.ignoredBranches ?? filters.ignoredBranches,
        ignoredUsers: config.ignoredUsers ?? filters.ignoredUsers,
        ignoredPayloads: config.ignoredPayloads ?? filters.ignoredPayloads,
        ignoredCheckRuns: config.ignoredCheckRuns ?? filters.ignoredCheckRuns,
        executeMergeQueueBranches:
          config.executeMergeQueueBranches ?? filters.executeMergeQueueBranches,
        hideDetailsBody: config.hideDetailsBody ?? filters.hideDetailsBody,
        diffViewer: config.diffViewer ?? filters.diffViewer,
      };
    }
    return new BoundEnv(this.base, filters);
  }

  getTarget(name: string): TargetConfig | undefined {
    return this.targets.get(name.toLowerCase());
  }

  /**
   * @param {String} branch
   * @return {boolean}
   */
  isIgnoredBranch(branch: string): boolean {
    if (
      !this.filters.executeMergeQueueBranches &&
      branch.startsWith('gh-readonly-queue/')
    ) {
      return true;
    }

    return (
      (this.filters.ignoredBranchPattern != null &&
        branch.match(this.filters.ignoredBranchPattern) != null) ||
      this.filters.ignoredBranches.includes(branch)
    );
  }

  /**
   * @param {String} user
   * @return {boolean}
   */
  isIgnoredUser(user: string): boolean {
    return this.filters.ignoredUsers.includes(user);
  }

  /**
   * @param {String} payload
   * @return {boolean}
   */
  isIgnoredPayload(payload: string): boolean {
    return this.filters.ignoredPayloads.includes(payload);
  }

  /**
   * @param {String} name
   * @return {boolean}
   */
  isIgnoredCheckRun(name: string): boolean {
    return this.filters.ignoredCheckRuns.includes(name);
  }

  async buildDebugPaste(embed: any): Promise<string> {
    embed = JSON.stringify({
      files: [
        {
          content: {
            format: 'text',
            value: embed,
          },
        },
      ],
    });

    embed = await (
      await fetch('https://api.pastes.dev/post', {
        headers: {
          'user-agent': 'disgit',
          'content-type': 'application/json',
        },
        method: 'POST',
        body: embed,
      })
    ).text();

    embed = JSON.stringify({
      content: embed,
    });
    return embed;
  }
}
