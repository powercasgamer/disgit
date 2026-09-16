# disgit

A Cloudflare Worker (or Docker Container) which provides better GitHub->Discord webhook integration than the built-in Discord webhook executor.

You can use this Cloudflare worker by following the steps after clicking the button below

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/JRoy/disgit)

You can also deploy disgit to docker container:

- Docker Compose: Clone this repository and run `docker compose up --build -d`.
  - The worker will be started on port 8080
- Docker Image: The disgit container image is published to the GitHub Container Registry [here](https://github.com/JRoy/disgit/pkgs/container/disgit). For more information on how to authenticate with GitHub's container registry, check the help article [here](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry).

## Routing

There are two ways to point GitHub at a disgit instance.

### Named targets (recommended)

Set the `TARGETS` environment variable to a JSON routing table and one instance can serve
any number of orgs and channels:

```jsonc
{
  "mizule": {
    "webhook": "https://discord.com/api/webhooks/111.../tokenA",
    "secret": "<the GitHub webhook secret for this org>",
    "ignoredUsers": ["dependabot[bot]"],
    "routes": {
      "releases": { "threadId": "222..." },
      "ci": {
        "webhook": "https://discord.com/api/webhooks/333.../tokenC",
        "ignoredCheckRuns": ["Codecov"],
      },
    },
  },
  "sunny": { "webhook": "...", "secret": "..." },
}
```

GitHub is then pointed at one of:

| URL                                   | Goes to                                        |
| ------------------------------------- | ---------------------------------------------- |
| `https://your.host/mizule`            | the target's webhook                           |
| `https://your.host/mizule/1402938...` | that webhook, posting into thread `1402938...` |
| `https://your.host/mizule/releases`   | the named `releases` route                     |

The second segment is read as a thread id when it is a Discord snowflake (17-20 digits) and
as a named route otherwise. Target and route names are case-insensitive and may not be all
digits, so they can never be confused with a webhook id.

Every field other than `webhook`, `secret`, `threadId` and `routes` is a filtering option
(see below). A route inherits its target's settings, and a target inherits the process-wide
environment variables; anything set at a deeper level wins.

**`secret` is required on every target**, and is verified against GitHub's
`X-Hub-Signature-256` header. A named URL is guessable, so without it anyone who knows the
hostname could post whatever they liked into the channel. Use a different secret per target:
a shared one would let any org you have onboarded post into any other org's channel.

A thread id only works for threads in the channel the webhook belongs to. To reach a
different channel, give the route its own `webhook`.

### Legacy paths

`https://your.host/<webhook_id>/<webhook_token>` still works exactly as before, and needs no
`TARGETS` entry. If `GITHUB_WEBHOOK_SECRET` is set, these requests are now signature-checked
too — previously the check was disabled, so set it only once GitHub is configured to send it.

## Environment Variables

disgit has the following optional environment variables that you can use to customize your instance;

- `TARGETS` - The JSON routing table described above. Treat it as a secret; it contains webhook tokens.
- `GITHUB_WEBHOOK_SECRET` - Webhook secret for the legacy `/<id>/<token>` paths. Named targets use their own `secret`.
- `IGNORED_BRANCHES_REGEX` - A regex pattern for branches that should be ignored (per-target key: `ignoredBranchesRegex`)
- `IGNORED_BRANCHES` - A comma seperated list of branches that should be ignored (per-target key: `ignoredBranches`)
- `IGNORED_USERS` - A comma seperated list of users that should be ignored (per-target key: `ignoredUsers`)
- `IGNORED_PAYLOADS` - A comma seperated list of webhook events that should be ignored (per-target key: `ignoredPayloads`)
- `IGNORED_CHECK_RUNS` - A comma separated list of check run names that should be ignored (per-target key: `ignoredCheckRuns`)
- `DEBUG_PASTE` - Set to `true` to enable debug embeds.
- `EXECUTE_MERGE_QUEUE_BRANCHES` - Set to `true` to unignore merge queue related branches. (per-target key: `executeMergeQueueBranches`)
- `HIDE_DETAILS_BODY` - Set to `true` to omit the body of details tags from messages. This will cause just summary to be shown in the message. (per-target key: `hideDetailsBody`)

## Supported Events

The following webhook events are supported as of now;

- [check_run](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#check_run)
- [commit_comment](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#commit_comment)
- [create](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#create)
- [delete](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#delete)
- [deployment](https://docs.github.com/en/developers/webhooks-and-events/webhooks/webhook-events-and-payloads#deployment)
- [deployment_status](https://docs.github.com/en/developers/webhooks-and-events/webhooks/webhook-events-and-payloads#deployment_status)
- [discussion](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#discussion)
- [discussion_comment](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#discussion_comment)
- [fork](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#fork)
- [gollum](https://docs.github.com/en/developers/webhooks-and-events/webhooks/webhook-events-and-payloads#gollum) (wiki)
- [issue_comment](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#issue_comment)
  - This event also sends pull request comments..._sigh_
- [issues](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#issues)
- [package](https://docs.github.com/en/webhooks-and-events/webhooks/webhook-events-and-payloads#package)
- [ping](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#ping)
- [pull_request](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#pull_request)
- [pull_request_review](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#pull_request_review)
- [pull_request_review_comment](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#pull_request_review_comment)
- [push](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#push)
- [release](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#release)
- [star](https://docs.github.com/en/developers/webhooks-and-events/webhook-events-and-payloads#star)
- ...feel free to contribute more that suit your needs!
