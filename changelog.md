# Changelog

> What changed in each Ryot release, newest first.

Each release since v11 is listed here. Earlier releases are on [GitHub](https://github.com/IgnisDa/ryot/releases).

## 11.1

### 11.1.0

Released 2026-12-31 · [GitHub release](https://github.com/IgnisDa/ryot/releases/tag/v11.1.0)

You can choose what stays in your navigation and log activity straight from Upcoming and Trending. Large libraries load faster, new journal entries appear right away even if your device clock is ahead, and notifications for new episodes and videos arrive on time.

#### Before you upgrade

* If you use [`client.assets.resolve`](https://github.com/IgnisDa/ryot/blob/main/packages/plugin-client-sdk/README.md#capabilities), match results by `asset` instead of position. The method skips missing local files and files owned by someone else instead of failing the whole request.
* If you’re updating from 11.0.0 or 11.0.1, let running imports finish first. This update can interrupt an import and lose its uploaded file, and [starting over](https://docs.ryot.io/importing/overview#before-you-import) can create duplicates.
* Set [`FRONTEND_URL`](https://docs.ryot.io/self-hosting/configuration), or `config.frontendUrl` in the Helm chart, to the exact address you use to open Ryot. Without it, Ryot stops at startup to prevent sign-in failures.
* If your plugin runs the same host call’s Effect twice, including through `Effect.retry`, [cache the value or call the method again](https://docs.ryot.io/plugins/reference/execution#host-call-budget-and-cache). In runs Ryot can replay, including workflow activities and provider `details`, the second read fails because Ryot frees the result after the first.

#### After upgrading

* If you bookmarked [Trackers](https://docs.ryot.io/concepts/trackers) or [Your Ryot apps](https://docs.ryot.io/concepts/apps), update the bookmarks to `/settings/trackers` and `/settings/apps`. Both pages now open inside Settings.
* Before rebuilding a plugin that uses [`readFoldSubjects`](https://docs.ryot.io/plugins/reference/execution#incremental-correctness), add a `loadIds` query. Update `loadPage` to take event IDs (or `undefined` for all events) as its second argument and the cursor as its third, and return each event’s `id`.
* If you made an account backup with 11.0.0 or 11.0.1 that includes uploaded covers or other artwork, create a new one in [Settings → Backups](https://docs.ryot.io/self-hosting/backups#create-an-account-backup). The old backup can’t be restored.
* If Plex playback paused itself, open [Settings → Integrations](https://docs.ryot.io/integrations/overview#other-integrations-pause), select the integration and choose **Save and resume**. Ryot now ignores Plex messages about backups and new devices that used to count as failed plays.

#### For developers

* Plugins can use [RyotQL](https://docs.ryot.io/plugins/reference/queries) to sort entities by the number of outgoing relationships of each schema with `relationshipCount`. An ungrouped `count` can set a `limit` to stop early.
* List timestamps that only record when a source last confirmed its data in [`freshnessProperties`](https://docs.ryot.io/plugins/reference/data-contracts#freshness). When only those timestamps change, Ryot saves them without running hooks or folds or changing `updatedAt`.
* Sink integration providers can use [`prepare`](https://docs.ryot.io/plugins/reference/imports-and-ingestion#prepared-deliveries) to return everything a webhook saves in one call. Use [`supersede`](https://docs.ryot.io/plugins/reference/imports-and-ingestion#superseded-deliveries) to identify waiting deliveries that newer ones replace.
* Provider [`details`](https://docs.ryot.io/plugins/reference/package-layout#population-levels) can return about 40 MB of child entities, and folds can return as much in `events` and `rollups`. Ryot runs `details` once per part, so the order of child entities must be stable.
* Rebuilding with the current CLI makes plugins smaller by sharing Ryot’s backend SDK across scripts and omitting unused schemas. The new build format alone doesn’t require you to rebuild installed plugins.
* `ryot --version` now prints the version of the `@ryot-io/cli` package you installed instead of `v0.0.0`.
* `POST /entities/populate` now answers `409` with the reason `backlog-full` when too many provider requests are already waiting, instead of `500`. Try again later.
* A [plugin cron](https://docs.ryot.io/plugins/reference/data-contracts#crons) no longer waits for other plugins’ crons. If its previous run is still active, Ryot skips the next scheduled run.

#### New

* For titles already in your library, plays and playback positions from Plex, Jellyfin, Emby and Kodi usually appear in about a second. When updates pile up, Ryot catches up faster by skipping intermediate positions while keeping finished plays.

* Use the three-dot menu in Upcoming, Trending and Suggested for you \[PRO] to log activity, add a title to a collection, or rate and review it. For untracked titles, you can also choose **Add to backlog**.

  Thanks to @joaocnat.

* Use [Edit navigation](https://docs.ryot.io/concepts/sidebar#edit-navigation) to remove **Home**, **Search** or **Ask Ryo** from the sidebar and phone bar. If you remove Home, Ryot opens the first page in your list.

* After repeated failures, Ryot [delays scheduled syncs](https://docs.ryot.io/integrations/overview#scheduled-integrations-try-less-often) by up to 12 hours and returns to the usual schedule after a successful sync. **Settings → Integrations** shows when Ryot can try again and lets you try sooner with **Sync all**.

#### Fixed

* Everything you log, including **Today’s note** on Home, appears in your journal right away even if your device clock is ahead of the server’s.

* An integration run shows **Waiting for setup** only when something needs setting up. If file storage is unavailable when Ryot accepts a play, Ryot can recover it when storage returns within a week.

* Large imports can finish even when the server is busy or many records don’t match, and the report lists records that need attention. Starting with this version, imports and integration syncs can continue through future updates.

* YouTube imports and syncs save videos even when YouTube blocks the player on your server. Music syncs tell you when watch history is off, and imports no longer count removed videos as watched.

* If a picture is missing, you can still see the other pictures, edit the item and create a backup without the missing file.

* Ryot no longer misses plays when updates arrive together or out of order, or when it already has the episode’s show. New plays keep the time Ryot received them even if it adds them hours later.

* **Log activity** no longer switches from **Finished** to **Progress** by itself while you fill it in.

* A site you exclude right after opening the browser extension stays excluded. Before, the extension sometimes kept recording it until its next refresh.

* You can add, refresh and import shows with thousands of episodes or cast members without timing out. Progress and totals for long shows and frequently logged titles and exercises catch up the next time you log or edit an activity.

* When you add many video games at once, Ryot stays within IGDB’s request limit so every game can load its details.

* Shows, Podcasts, People and Companies load faster in large libraries. **Add section** on shared pages no longer times out while loading lists.

* Searches, imports and other downloads now keep working when one of a service’s addresses can’t be reached from your server. Ryot uses another address of the same service, as browsers do.

* The exercise library is now refreshed every night instead of once a week. If a download fails, Ryot tries again the next night.

* Notifications for new episodes and videos arrive on time even if you follow hundreds of titles. Ryot checks ended and canceled shows weekly unless an episode came out recently or another is due.

* Signing in no longer shows an error for a moment before Home opens.

* You can restore an account backup into an empty account even if you’ve already opened it in the app.

* Integration syncs no longer stall after a burst of plays or a server restart. Audiobookshelf and Plex libraries also sync faster.

* **What’s new** shows every release that came out after you joined. It could skip one, such as a release from the day you created your account.

* Vietnamese text no longer shows overlapping accents or letters in a different font.

* The workout editor shows weights in pounds without extra decimal digits in the weight field and the **Previous** column.

  Thanks to @HotWinterDays.

* The server log now shows a warning when your [Pro key](https://docs.ryot.io/self-hosting/pro-key) isn’t accepted, for example because only part of it was copied. Before, only debug logs mentioned it.

* Upgrading from v10 keeps every copy of a picture uploaded more than once. Earlier upgrades kept only the first copy, leaving some exercises and workouts without pictures.

* When Ryot can’t accept what a media server or other integration sends, the server log now says why.

* The server log no longer fills with errors when someone’s integration can’t reach its service. The person still sees what went wrong in **Settings → Integrations**, and unexpected failures are still logged.

* This update recalculates everyone’s totals once. Future updates only recalculate them when the calculation changes.

* Impersonating a user from Server administration no longer shows an error for a moment before that user’s library opens.

* Ryot retries writes to S3-compatible storage after a temporary outage or a dropped connection. If a write still fails, the server log shows the HTTP status for a rejected conditional write or an error code for other failures.

* Ryot starts on older Linux kernels, including some Synology NAS and Proxmox VE systems, and warns when [plugin isolation](https://docs.ryot.io/self-hosting/deployment#plugin-runtime-requirements) is reduced. If Landlock is disabled at boot, Ryot starts only when seccomp is available.

  Thanks to @Gronda74.

* Ryot removes unused titles on time, skips unnecessary writes when checking for updates and clears finished background records after about a day. The first startup clears old records, which can take a minute or two on large servers, and PostgreSQL reuses the freed space.

## 11.0

### 11.0.1

Released 2026-12-29 · [GitHub release](https://github.com/IgnisDa/ryot/releases/tag/v11.0.1)

#### After upgrading

* Only you can create or revoke API keys when signed in to the Ryot website or app. Existing keys still work, so review [Settings → Connected apps and keys](https://docs.ryot.io/concepts/account-and-security#api-keys) and revoke any key you don’t recognize, even if you already revoked the original key.

  See [GHSA-v363-5jqw-qx67](https://github.com/IgnisDa/ryot/security/advisories/GHSA-v363-5jqw-qx67). Thanks to @Iceo96.

#### Security

* Only you can create, download, restore or delete account backups when signed in to the Ryot website or app. API keys and connected apps can no longer use backups to read private tracker entries.

  See [GHSA-43mj-j63h-hcx6](https://github.com/IgnisDa/ryot/security/advisories/GHSA-43mj-j63h-hcx6). Thanks to @Iceo96.

### 11.0.0

Released 2026-12-27 · [GitHub release](https://github.com/IgnisDa/ryot/releases/tag/v11.0.0)

You could already track the cookbooks you read. Now you can track the recipes you try from them, too. Save a photo each time you make a dish, rate the result and leave yourself a note for next time.

Media and Fitness still come with Ryot, and you can create your own trackers for anything else.

#### Before you upgrade

* Ryot moves from GPLv3 to the [Elastic License 2.0](https://www.elastic.co/licensing/elastic-license) in v11, and you can still self-host the Community edition for free. If you offer Ryot as a hosted or managed service, review the license before upgrading.
* Update to the latest v10 release, let imports finish and back up your database and any S3 files. Before you start v11 for the first time, follow the [upgrade guide](https://docs.ryot.io/self-hosting/upgrading.html#upgrade-from-v10-to-v11) to allow at least 1.5 GB of memory, configure storage, rename settings, set your provider keys and temporarily turn off automatic restarts.
* Allow [local services](https://docs.ryot.io/self-hosting/configuration.html#private-network-access) in `SERVER_EGRESS_ALLOWED_NETWORKS`, which replaces `NOTIFICATIONS_ALLOW_PRIVATE_NETWORKS`. To avoid startup errors, set [`SERVER_SMTP_SERVER`, `SERVER_SMTP_USER` and `SERVER_SMTP_PASSWORD`](https://docs.ryot.io/self-hosting/configuration.html#smtp-delivery-settings) together or leave all three unset, and do the same for the three [single sign-on settings](https://docs.ryot.io/self-hosting/configuration.html#oidc-provider).

#### After upgrading

* If **Upgrade report** appears in **Settings**, open it to see what needs attention. [Saved filters, share links and access to other people’s collections](https://docs.ryot.io/self-hosting/upgrading.html#what-to-expect-after-the-upgrade) didn’t carry over from v10.
* Ryot won’t send reminders from v10 until you pick a time. In **Settings → Reminders**, choose **Schedule reminder** for each one under [Needs scheduling](https://docs.ryot.io/concepts/reminders.html#manage-your-reminders).
* If you used two-factor authentication in Ryot v10, [set it up again](https://docs.ryot.io/concepts/account-and-security.html#turn-on-two-factor-authentication) in **Settings → Account** and save your new backup codes.
* \[PRO] \[BETA] If you used the v10 browser extension, set up [Streaming websites](https://docs.ryot.io/integrations/streaming-websites.html#set-it-up) and install the new extension to resume tracking what you watch.
* If you used Generic JSON in v10, recreate each integration as a [Data webhook](https://docs.ryot.io/importing/data-json.html#send-a-webhook). Update your scripts to use the new webhook URL and send data in the v11 format.
* Old passwords no longer work, so open **Server administration → Users** and [send a reset link](https://docs.ryot.io/self-hosting/upgrading.html#sign-in-again) to each person who signs in with a password. For single sign-on, change the redirect URL at your provider to `<FRONTEND_URL>/api/auth/callback/oidc`.
* Ryot Pro keys bought before v11 expire three months after its release. [Regenerating your key](https://docs.ryot.io/self-hosting/upgrading.html#make-a-new-pro-key) invalidates the old one immediately, so do it when you’re ready to update `SERVER_PRO_KEY` and restart Ryot.
* Update any filters that match “Ryot notification” because [email subjects](https://docs.ryot.io/concepts/notifications.html) now describe what happened.
* \[PRO] If you connected YouTube Music in v10, the [YouTube integration](https://docs.ryot.io/integrations/youtube.html) now also records videos and counts Shorts by default. To track only music, open **Settings → Integrations → YouTube** and turn off **Sync videos** and **Count Shorts**.

#### For developers

* Ryot removed the v10 GraphQL API. When rewriting scripts, use [API key permissions](https://docs.ryot.io/self-hosting/authentication.html#api-keys) to allow, block or require approval for changes.

#### New

* Build [personal trackers](https://docs.ryot.io/concepts/trackers.html) with your own fields and pin your favorites to [Home](https://docs.ryot.io/concepts/home.html). From there, write a daily journal entry or add shortcuts for things you log often.
* Compare your reading, watching and training against the previous period in [Analytics](https://docs.ryot.io/concepts/analytics.html), and switch between charts and tables.
* Create [apps](https://docs.ryot.io/concepts/apps.html) on one account so your gym tablet opens to a timer and your phone opens to Home.
* You choose whether to share [usage statistics](https://docs.ryot.io/self-hosting/telemetry.html) in **Settings → Account → Privacy**. If you agree, Ryot shares daily totals of how you use the app without sending your titles, notes or health measurements.
* Add a [passkey](https://docs.ryot.io/concepts/account-and-security.html#sign-in-with-a-passkey) to sign in with your fingerprint, face or screen lock.
* \[PRO] Install or build [plugins](https://docs.ryot.io/plugins/overview.html) that add new pages, trackers and integrations to your account.
* \[PRO] With an AI provider set up, ask [Ryo](https://docs.ryot.io/concepts/ryo.html) which books you finished this year or have it build a tracker. You can also connect [Claude or ChatGPT](https://docs.ryot.io/concepts/mcp.html) through MCP and choose whether it can log entries for you.
* Use [Search](https://docs.ryot.io/concepts/search.html) in the sidebar (**Ctrl+K** or **⌘K**) to search your library, look up new titles or jump to a page.
* Turn a reading list into a [shared page](https://docs.ryot.io/concepts/sharing.html) that friends can browse without an account. You choose whether to include your ratings and reviews.
* [Log and rate YouTube videos](https://docs.ryot.io/media/tracking.html#videos), follow channels or [import your watch history, songs and playlists](https://docs.ryot.io/importing/youtube.html) from Google Takeout. Track daily counts of [Shorts, TikToks and Reels](https://docs.ryot.io/media/tracking.html#short-videos) without adding each clip to your library.
* Restore your history, trackers and uploads into an empty account with an [account backup](https://docs.ryot.io/self-hosting/backups.html#account-backups). Ryot can’t import v10 JSON exports.
* For [notification emails](https://docs.ryot.io/self-hosting/configuration.html#smtp-delivery-settings), set `SERVER_SMTP_PORT=587` for STARTTLS or keep port 465 for implicit TLS. On other ports, Ryot requires STARTTLS unless you set `SERVER_SMTP_SECURE=true` for implicit TLS.