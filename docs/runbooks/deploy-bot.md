# Runbook: deploy and operate the bot

The bot is the Next.js app in `apps/web-app`, deployed to the Vercel project `rondo`
(Git-connected to `getrondo/rondo`: `production` → production, pull requests → previews).

## Secrets

All values live in Infisical project `getrondo` (`prod`, `dev`); never paste them anywhere else.

| Name | Where | Purpose |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Vercel production | Bot API token from @BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Vercel production | Checked against Telegram's `X-Telegram-Bot-Api-Secret-Token` |
| `CRON_SECRET` | Vercel production | Bearer token Vercel Cron sends to `/api/cron/maintenance` |
| `RONDO_OWNER_TG_USER_IDS` | Vercel production | Comma-separated Telegram user ids with full admin rights |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Neon integration, production only | Pooled runtime URL; unpooled URL for migrations |

The AI Gateway authenticates with Vercel OIDC on deployments; set `AI_GATEWAY_API_KEY` only
for local runs.

To copy a secret from Infisical to Vercel without printing it:

```bash
isec run getrondo prod -- sh -c 'printf %s "$CRON_SECRET" | vercel env add CRON_SECRET production --sensitive --yes'
```

## Deploy

The owner starts **Prepare release** from Actions on `main`. Only that opens or refreshes the release PR. Ordinary merges do not deploy. The PR contains only the version, manifest and changelog. Approve its Actions runs if GitHub holds bot PRs for review, or close and reopen the PR. Dispatch again if `main` advances before merge.

Merging the release PR creates the tag and GitHub Release. The workflow **Release** checks out that SHA, runs types, tests, Postgres races and the web build, then uses the workflow token to fast-forward `production`.

The workflow checks the [GitHub deployments API](https://docs.github.com/en/rest/deployments/deployments) for up to ten minutes. The newest deployment by `vercel[bot]` for the release SHA in `Production` must have a successful latest status. A failure or error stops the job immediately. The job checks the branch tip again before accepting success. Preview deployments and commit statuses cannot confirm production. The workflow and its local tests use `jq`.

### One-time web app move (step 12)

Previews and production share the Vercel **Root Directory**. Keep this as the only open PR during the switch. Immediately before merging, change the project’s **Settings → Build and Deployment → Root Directory** from `apps/web` to `apps/web-app`. Run the PR preview with that setting and verify `/game` before merging. Previews for older branches will fail until those branches rebase onto the move.

Start **Prepare release** immediately after the merge and verify the release before starting step 13. To restore service, promote the previous successful production deployment in Vercel. Leave **Root Directory** at `apps/web-app` so the next build can find the app. Change it back to `apps/web` only if the move itself is reverted on `main`, at the same time as that revert.

### Before merging the workflow

1. Create `production` at the currently deployed commit. It must exist and be the Vercel production branch **before merge**. Keep `main` disabled in `apps/web-app/vercel.json`. Check that the [Vercel GitHub integration](https://vercel.com/docs/git/vercel-for-github) publishes deployment records: the project setting `gitProviderOptions.createDeployments` must be `enabled`. If only commit statuses appear, the workflow will time out even after a successful build.
2. Keep deletion and force pushes blocked on both branches in a ruleset with no bypass. Keep PR and up-to-date check requirements on `main` only. Protect workflow changes because any workflow with write access to contents can act as GitHub Actions.
3. Do not add an update restriction for `production`. An organization ruleset cannot exempt the built-in GitHub Actions app, so the release could not move the branch. Nobody moves `production` by hand, except in [Recovery](#recovery).

Enable Actions to create pull requests and allow the release workflow to create version tags. Require GitHub Actions checks `lint-title` and `Required CI`. Use squash merges with the PR title and body.

### Recovery

If GitHub refuses to move `production` because workflow files changed, the owner fast-forwards the branch to the release SHA once and runs the failed job again: `gh api -X PATCH repos/getrondo/rondo/git/refs/heads/production -f sha=<release-sha> -F force=false`.

If a check or deploy fails, use **Re-run failed jobs** on the original release run so the release SHA survives. If the branch already points at the release, check the Vercel deployment and retry it there if necessary. Roll back in Vercel, never by rewriting the branch or tag. After rollback, explicitly promote the next verified deployment in Vercel.

The production build first runs
`bun run --filter @rondo/db db:migrate` against the unpooled Neon URL, then builds the app.
The Vercel project must not set `ENABLE_EXPERIMENTAL_COREPACK`: Corepack does not know Bun and stops the build. Going back to pnpm needs it at `1` again.

After the first production deploy, and whenever the domain, `allowed_updates` or the command list changes, register the webhook with `webhook:set` (runs `packages/telegram/script/set-webhook.ts`).
It also sets the commands: everyone sees `/start`; each owner from `RONDO_OWNER_TG_USER_IDS` sees
`/newgame`, `/games`, `/menu`, `/start`, `/reset`. Other admins get the same list the first time they open `/start` or `/menu`:

```bash
isec run getrondo prod -- sh -c 'RONDO_WEBHOOK_URL=https://<production-domain>/api/telegram bun run --filter @rondo/telegram webhook:set'
```

## Connect the community group

1. In @BotFather: `/setprivacy` → **Disable** for the bot, so it sees every group message.
2. Follow [add-bot-to-group](add-bot-to-group.md): the owner loads the known groups and the approver, the organizer adds the bot and
   answers it privately. Nothing is sent to a group by linking it.
3. Bots cannot list existing members, so people appear once they write, vote or join. The bot reads games only in the bound topic.
   In General, or in a group without topics, the whole group outside other topics counts.
4. Set the language of the group and the poll template once (`isec`, production database, ask the owner first).
   Use `uk` for Ukrainian, `en` for English or `de` for German in `default_locale`.
   Placeholders: `{weekday}`, `{date}`, `{time}`, `{place}`, `{station}`, `{fields}`, `{places}`. One without a value
   disappears with the separator beside it. Without a template the bot uses a generic one. The import keeps both.

   ```sql
   update org.community
   set default_locale = 'uk',
       settings = settings || '{"poll": {"question": "{weekday}, {date}, {time} {place}, {station}!\n\n{fields}, {places}", "answers": ["+", "-"]}}'
   where slug = '<community-slug>';
   ```

   Short names and stations of the places are set through the assistant.
5. Make every organizer an admin through the assistant (they must have written in the group first). Polls, line-ups and cancellations posted by anyone else are ignored.

From then on the bot keeps sessions, line-ups and cancellations current, and admins run the community
from a private chat:

- `/newgame` opens the most likely next game as the exact poll, ready for ✅. The other likely game, the
  size row and the time, place and day buttons change it in place; 🛠 walks through day, place, time and size.
  It needs only the database and Telegram: the AI gateway is not involved.
- `/menu` (and `/start`) shows the next game; `/games` lists upcoming and recent games, each with a card to post
  its poll, change time, place or size, balance teams or cancel.
- 🔁 on the preview switches where the poll goes: a linked group, several groups (one poll, forwarded), or
  "👤 Мені, перешлю сам": the poll comes to the admin's private chat to forward by hand; votes on the copies count.
- 🗑 on the card deletes a future game made by the bot that only admins voted in, so a test leaves no statistics.
- Any other text goes to the assistant; `/reset` clears that conversation.
- A place without an address gets a "📍 Address" hint on the preview: an admin sends a location pin, a Google Maps
  link or the address, and the poll shows it with a route button.

## Back up and restore

Before a migration reaches production, take a dump with the unpooled URL and keep it until the release is stable:

```bash
isec run getrondo prod -- sh -c 'pg_dump --format=custom --file=rondo-$(date +%F).dump "$DATABASE_URL_UNPOOLED"'
```

Restore all or nothing: `--single-transaction` rolls back on the first error, `--clean --if-exists` drops what the dump recreates.

```bash
isec run getrondo prod -- sh -c 'pg_restore --clean --if-exists --single-transaction --no-owner --dbname="$DATABASE_URL_UNPOOLED" rondo-<date>.dump'
```

Ask the owner first; a restore overwrites everything written since the dump. Try it on a Neon branch before production.

Production deploys the new migration before the new code is live, so every migration must work with the previous deployment:
add nullable columns or tables, never rename or drop in the same release. A drop ships one release after the code stopped using it.

## Operate

- **Logs:** `vercel logs rondo` or the Vercel dashboard; every update and tool call is traced
  with an Effect span (`Bot.*`, `<ServiceName>.*` such as `DecisionService.*`, `Assistant.*`).
- `ingest_game_ambiguous` identifies the community where a message matched several games. The bot skips that match.
- **Webhook health:** `getWebhookInfo` shows pending updates and the last error.
- **Pending proposals:** `select * from comms.pending_action order by created_at desc`.
  `action_payload_invalid` identifies an unreadable proposal by `actionId`. `action_failed` records the action id, cause codes and failure code
  and includes `isUncertain` for Telegram errors.
- **Uncertain polls:** `select id, kind, created_at from comms.pending_action where status = 'failed' and result -> 'failure' ->> 'code' = 'result_uncertain'`
  (rows before the failure codes have the text in `result ->> 'reason'`) lists actions whose send Telegram did not answer
  in time. A new game was not stored, and nothing is sent again. If its poll is in the group, delete it,
  then ask for the game again. A game with an open poll is not announced twice: if that poll was deleted in Telegram, set
  its `comms.telegram_poll.closed_at` first.
- **Audit:** `select * from audit.log order by at desc`.
- **Admin menus:** `select * from comms.admin_state` shows one row per admin with an open screen or typed input;
  rows expire after 30 minutes, and deleting one only closes that screen.
  `dialog_draft_invalid` reports an unreadable draft by community id and revision without logging the draft or admin id.
- **Import again:** see [import-telegram-history](import-telegram-history.md); stop re-importing
  once the bot has run sign-ups on imported sessions.
