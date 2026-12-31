# Integrations

> Keep Ryot in step with the apps and servers you already use, automatically, with webhook, scheduled, push and browser integrations.

An integration keeps Ryot up to date from another app on its own. What you watch in Plex, read in Komga or play on Spotify is recorded for you.

To bring over your past history in one go, use an [import](/importing/overview) instead. Many people do both: import their history once, then add an integration for everything after that.

Integrations work in one of four ways, shown next to each one in Ryot:

* [Webhook](#webhook): the other app tells Ryot about each play as it happens.
* [Scheduled](#scheduled): Ryot checks the other app every few minutes for anything new.
* [Push](#push): Ryot sends changes out to the other app.
* [Browser](#browser): the Ryot browser extension reports what you do on websites.

## Connect a service

1. Open **Settings**, then **Integrations**, and select **Connect a service**.
2. Under **Choose a service**, pick the app. If your server needs setting up first, the list says so.
3. Under **Provide the details**, fill in what the app needs, such as its address and an API key. Below that, **Integration settings** has the [common settings](#common-settings).
4. Select **Continue**, check the summary under **Review and connect**, then select **Connect**.
5. For a webhook integration, open it under **Connected** and copy its **Webhook URL** into the other app. For a browser integration, follow the steps shown there in each browser.

Each service’s page has the exact steps.

### Common settings

Every integration has these settings under **Integration settings**:

| Setting                         | What it does                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Paused**                      | Stops the integration for now. It keeps its settings.                                                 |
| **Name**                        | An optional name, handy when you have two of the same kind.                                           |
| **Pause after repeated errors** | Pauses the integration if it keeps failing. On by default. See [When a run fails](#when-a-run-fails). |
| **Minimum progress**            | Ignores progress below this percentage. Default 2.                                                    |
| **Maximum progress**            | Counts progress above this percentage as finished. Default 95.                                        |

The progress settings ignore a few seconds of accidental playback, and count a movie as watched when you skip the end credits. Push integrations and the Data webhook don’t have them. Scheduled integrations don’t have **Pause after repeated errors**, because they [try less often](#scheduled-integrations-try-less-often) instead.

### Choose the name shown in your history

When an integration records media activity from one service, **Name** sets the source shown in new history entries. For example, name two connections **Home** and **Family** to tell your servers apart. Leave it blank to use the service name.

To change it, open the connection, edit or clear **Name** and select **Save changes**. The next sync uses the new name. Earlier entries keep their source even if you delete the connection.

Streaming websites always record the site you visited. YouTube keeps YouTube and YouTube Music separate.

## Manage your integrations

* **Sync now:** select **Sync all** to check every scheduled integration right away.
* **Pause one integration:** open it, turn on **Paused** and select **Save changes**.
* **Pause all of them:** turn on **Pause integrations** at the top of the page.
* **Spot a problem:** the list says when an integration’s last syncs failed and why, or that nothing has arrived yet.
* **See what it did:** open an integration to see its **Recent runs**. Each one opens a report like an [import report](/importing/overview#read-the-import-report), with what was added and anything that didn’t come across.
* **Delete:** open the integration, select **Integration actions**, then **Delete integration**. Anything it already added stays in your library.

## When a run fails

A run fails when Ryot can’t finish it, such as when the other app can’t be reached or a token has expired. A few titles Ryot couldn’t recognize don’t fail the run; they’re listed in its report.

### Scheduled integrations try less often

When a [scheduled integration](#scheduled) keeps failing, Ryot waits longer before each new try: about 10 minutes after the second failure in a row, then twice as long each time, up to 12 hours. As soon as a sync works, it goes back to the normal schedule. Your **Integrations** page shows why it failed and when the next try is.

To try right away, select **Sync all**. Saving the integration also ends the wait.

After five failed runs in a row, Ryot sends you a notification. Add a [notification channel](/concepts/notifications) to get it.

### Other integrations pause

After five failed runs in a row, Ryot pauses the integration and sends you a notification. Home also shows which integration is paused. Select **Fix** there, correct the settings and select **Save and resume**, or select **Keep paused** to leave it off. Saving an integration also restarts the count. To keep it running however often it fails, turn off **Pause after repeated errors**.

While an integration is paused, anything the other app sends is ignored.

## Webhook

The other app sends what you play to a private address that Ryot gives you, called a webhook URL.

> **Keep webhook URLs private**
>
> Anyone with the URL can add data to your account. If one leaks, delete the integration and create a new one.

If your server still needs setting up when something arrives, Ryot holds it for up to seven days and adds it once setup is done. Its report shows **Waiting for setup** and what’s missing.

| Service                                              | What it does                                       |
| ---------------------------------------------------- | -------------------------------------------------- |
| [Kodi](/integrations/kodi)                           | Records movies and episodes you play in Kodi.      |
| [Emby playback](/integrations/emby-playback)         | Records what you play in Emby as you watch it.     |
| [Plex playback](/integrations/plex-playback)         | Records what you play in Plex as you watch it.     |
| [Jellyfin playback](/integrations/jellyfin-playback) | Records what you play in Jellyfin as you watch it. |
| [Data webhook](/importing/data-json#send-a-webhook)  | Sends records to Ryot from your own scripts.       |

## Scheduled

Ryot checks scheduled integrations every five minutes. Your server administrator can change how often with `SCHEDULER_FREQUENT_CRON_JOBS_SCHEDULE`; see [Configuration](/self-hosting/configuration).

| Service                                            | What it does                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| [Spotify](/integrations/spotify)Pro                | Records songs you finish on Spotify.                               |
| [Komga](/integrations/komga)                       | Keeps manga and books you're reading in step.                      |
| [AniList](/integrations/anilist)Pro                | Follows your AniList anime and manga list.                         |
| [YouTube](/integrations/youtube)Pro                | Records the videos you watch and the songs you play.               |
| [Audiobookshelf](/integrations/audiobookshelf)     | Keeps audiobooks, ebooks and podcasts you're listening to in step. |
| [Emby library](/integrations/emby-library)         | Brings in the movies and episodes you own on Emby.                 |
| [Plex library](/integrations/plex-library)         | Brings in watched titles and the copies you own from Plex.         |
| [Jellyfin library](/integrations/jellyfin-library) | Brings in the movies and episodes you own on Jellyfin.             |

## Push

Push integrations act when something changes in Ryot. They have no run history, and if the other app can’t be reached, Ryot doesn’t try again.

| Service                                                             | What it does                                                   |
| ------------------------------------------------------------------- | -------------------------------------------------------------- |
| [Sonarr](/integrations/sonarr)                                      | Sends shows you add to chosen collections to Sonarr.           |
| [Radarr](/integrations/radarr)                                      | Sends movies you add to chosen collections to Radarr.          |
| [Jellyfin watched status](/integrations/jellyfin-watched-status)Pro | Marks titles watched in Jellyfin when you finish them in Ryot. |

## Browser

The Ryot browser extension watches for what these integrations need, only after you allow each one in your browser. It needs [Ryot Pro](/self-hosting/pro-key). [Streaming websites](/integrations/streaming-websites) shows how to install and connect it. **Excluded sites** on the integration lists the websites it leaves out.

| Service                                                   | What it does                               |
| --------------------------------------------------------- | ------------------------------------------ |
| [Streaming websites](/integrations/streaming-websites)Pro | Records what you watch on streaming sites. |

## If something goes wrong

**A service says “Your server administrator needs to set …”** The service’s page explains what to add, and [Configuration](/self-hosting/configuration) shows how. Then reload Ryot, or select **Check setup again** if you see it.

**Nothing arrives from a webhook integration.** If the list says **Nothing received yet**, the other app isn’t reaching Ryot: check the webhook URL, and that the other app can reach your Ryot address. Otherwise open the integration and check its **Recent runs**.

**A scheduled integration shows “Never synced”.** Select **Sync all**, then open the integration and check its latest run.