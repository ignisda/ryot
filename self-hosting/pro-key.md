# Ryot Pro

> What Ryot Pro adds to a self-hosted server, how to activate it with a Pro key, and how to fix activation problems.

Ryot Pro adds extra features to your own server. Buy a Pro key, add it to your server’s settings, and everyone on that server gets the Pro features. Without a key, your server runs the free Community edition. Both use the same data, so you can switch at any time.

## What Pro adds

Without Pro, Ryot marks these features as needing Ryot Pro.

**Ryo and other apps**

* Chatting with [Ryo](/concepts/ryo), the built-in assistant
* Connecting [AI apps](/concepts/mcp) you already use, such as Claude or ChatGPT
* Recording what you watch on websites with the [browser extension](/integrations/overview#browser)
* Asking your own questions of your data from scripts, using [API keys](/self-hosting/authentication#api-keys)

**Shared pages**

* Sharing as many [pages](/concepts/sharing) as you like and combining lists, items, charts, text and photos on them
* Pages that keep up to date, with their own color and cover image
* Separate links with an end date, and a public address that other websites can embed

**Customizing**

* Installing extra [plugins](/plugins/installing) and having [Ryo](/concepts/ryo#build-a-plugin-with-ryo) build them
* [Reordering a collection](/concepts/collections#reorder-a-collection-)
* Filtering a [view](/concepts/views#browse-a-view) by date, or by more than one rule at once
* Longer and custom date ranges in [Analytics](/concepts/analytics#choose-a-date-range), and saving a report with **Save image**

**Media**

* Tracking automatically from [Spotify](/integrations/spotify), [AniList](/integrations/anilist), [YouTube](/integrations/youtube), [Streaming websites](/integrations/streaming-websites), and [Jellyfin watched status](/integrations/jellyfin-watched-status)
* Recommendations based on a collection or on what you finished last
* Notifications about things left in progress or on hold for a while

**Fitness**

* Creating and editing [workout templates](/fitness/templates)
* Adding notes to sets
* Replacing an exercise with a different one in a workout or template
* Adding images and videos to a whole workout, not only to its exercises
* Opening an exercise's past sessions from inside a workout
* Workout summaries and measurement charts over more than the last 30 days
* Turning on **Ask before resting** from inside a workout

## Activate Pro

1. Buy a Pro key from the [Ryot website](https://ryot.io).

2. Copy the whole key from the email, including `ryot_pro_` at the start, and add it to the `ryot` service as `SERVER_PRO_KEY`:

   **docker-compose.yml**

   ```yaml
   services:
     ryot:
       environment:
         - FRONTEND_URL=https://ryot.example.com
         # ...your other settings
         - SERVER_PRO_KEY=ryot_pro_<rest-of-your-key>
   ```

   On Kubernetes, set `secret.proKey.value` or `secret.proKey.existingSecret` in the [Helm chart](/self-hosting/deployment#kubernetes-helm).

3. Restart Ryot.

4. Check that Pro is on. Open [Ryo](/concepts/ryo). If you see **Ryot Pro required**, Ryot couldn’t confirm your key.

## How verification works

Ryot checks your key with `https://ryot.io` when it first needs to, then again every hour. Restarting Ryot checks it again right away.

If the key can’t be confirmed, your server switches to the Community edition. Nothing is deleted, and Pro features come back as soon as a check succeeds.

If the key isn’t accepted, the subscription has expired, or `ryot.io` can’t be reached or sends a reply Ryot can’t read, the logs show a warning.

Because Ryot checks once an hour, Pro can keep working for up to an hour after a subscription ends. If a check gets no usable answer from `ryot.io`, Pro turns off and Ryot tries again after a minute.

### What happens to your data without Pro

Everything people made with Pro features stays. They can still see it, but can’t make changes that need Pro until Pro is back. For example, Pro integrations stop, and editing a workout template says it needs Ryot Pro.

## If something goes wrong

1. Check that `SERVER_PRO_KEY` is the whole key from the email, with no extra spaces, quotation marks or period. Keys made since Ryot `v11` start with `ryot_pro_`.

2. Check that your subscription is active on the [Ryot website](https://ryot.io). If you bought your key before Ryot `v11`, make a new one there. It’s emailed to you. See [Upgrading](/self-hosting/upgrading#make-a-new-pro-key).

3. Check that your server can reach `https://ryot.io` over HTTPS.

4. Restart Ryot to check the key again right away, for example after renewing.

5. To check that Pro is on, open `<FRONTEND_URL>/api/system/config`. It lists `"pro"` under `entitlements` when your key is accepted.

6. Look for a warning in the server’s console output, or download the log file in **Server administration**, under **Server logs**. The file leaves out warnings if `SERVER_LOG_LEVEL` is `error`.

   * **Pro Key was not accepted:** Check the key and your subscription, as in steps 1 and 2.
   * **Pro Key has expired:** Renew your subscription, then restart Ryot.
   * **Failed to verify Pro Key:** Ryot got no usable answer from `ryot.io`. Check the connection, as in step 3.
   * **No warning:** Check that `SERVER_PRO_KEY` is set on the `ryot` service and isn’t empty.

## Privacy

To check your key, Ryot sends only the key itself. Keys bought before Ryot `v11` are checked with Unkey, a licensing service, until they stop working. No account data or usage information is sent.