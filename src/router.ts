import { BoundEnv, isSnowflake, RouteConfig } from './env';

export interface ResolvedRoute {
  /** Discord webhook URL, without query. */
  webhookUrl: string;
  /** Thread to post into, if any. */
  threadId?: string;
  /**
   * Secret the request must be signed with. Undefined means the route carries
   * its own credential in the path (the legacy form) and is unsigned.
   */
  secret?: string;
  /** Environment with the target's and route's overrides applied. */
  env: BoundEnv;
  /** Safe to log or return in an error body — never contains the token. */
  label: string;
}

export interface RouteError {
  status: number;
  message: string;
}

export function isRouteError(
  route: ResolvedRoute | RouteError,
): route is RouteError {
  return 'status' in route;
}

/**
 * Maps a request path onto a Discord webhook.
 *
 *   /<id>/<token>      legacy: the path is the Discord credential
 *   /<target>          the target's default webhook
 *   /<target>/<id>     that webhook, posting into thread <id>
 *   /<target>/<route>  a named sub-route of the target
 *
 * A Discord webhook id is always a snowflake and a target name never is, so the
 * first segment decides which form is in play with no ambiguity.
 */
export function resolveRoute(
  pathname: string,
  env: BoundEnv,
): ResolvedRoute | RouteError {
  const segments = pathname.split('/').filter(segment => segment.length > 0);

  if (segments.length === 0 || segments.length > 2) {
    return { status: 404, message: 'Not Found' };
  }

  const [first, second] = segments;

  if (isSnowflake(first)) {
    if (second === undefined) {
      return { status: 400, message: 'Missing Webhook Authorization' };
    }
    return {
      webhookUrl: `https://discord.com/api/webhooks/${first}/${second}`,
      secret: env.githubWebhookSecret,
      env,
      label: `webhook ${first}`,
    };
  }

  if (env.targetsError) {
    console.error(`Refusing to route: ${env.targetsError}`);
    return { status: 500, message: 'Target configuration is invalid' };
  }

  const target = env.getTarget(first);
  if (target === undefined) {
    return { status: 404, message: 'Not Found' };
  }

  let route: RouteConfig | undefined;
  let label = first.toLowerCase();
  let threadId = target.threadId;

  if (second !== undefined) {
    if (isSnowflake(second)) {
      threadId = second;
      label = `${label}/${second}`;
    } else {
      route = target.routes?.[second.toLowerCase()];
      if (route === undefined) {
        return { status: 404, message: 'Not Found' };
      }
      threadId = route.threadId ?? threadId;
      label = `${label}/${second.toLowerCase()}`;
    }
  }

  return {
    webhookUrl: route?.webhook ?? target.webhook,
    threadId,
    secret: route?.secret ?? target.secret,
    env: env.derive(target, route),
    label,
  };
}

/**
 * Builds the Discord execute URL, passing through any query GitHub was pointed
 * at (`?wait=true` and friends) and applying the route's thread.
 */
export function buildExecuteUrl(
  route: ResolvedRoute,
  search: URLSearchParams,
): string {
  const url = new URL(route.webhookUrl);
  for (const [key, value] of search) {
    url.searchParams.set(key, value);
  }
  if (route.threadId) {
    url.searchParams.set('thread_id', route.threadId);
  }
  return url.toString();
}
