# MediaTracker

> Import your MediaTracker movies, shows, books, audiobooks and games, with watch history, ratings and lists.

Bring over your [MediaTracker](https://github.com/bonukai/MediaTracker) library: movies, shows, video games, books and audiobooks, with the dates you saw them, your ratings and your lists.

## Before you start

* You need your MediaTracker address.
* Your server administrator needs to have set up TMDB if you have movies or shows, and IGDB if you have games. See [Movies and shows](/self-hosting/providers/movies-and-shows) and [Video games](/self-hosting/providers/video-games).

> **Servers on your own network**
>
> If MediaTracker runs on your home network, on the same machine as Ryot or in another container, allow its network first, as described in [Private network access](/self-hosting/configuration#private-network-access). Otherwise Ryot refuses to connect to it.

## Import your library

1. Sign in to MediaTracker and open **Application tokens**.
2. Give a new token a name, add it and copy it.
3. In Ryot, open **Settings**, then **Import data**. Select **Start an import** and choose **MediaTracker**.
4. Enter your MediaTracker address under **Server URL** and the token under **API key**.
5. If your MediaTracker server uses a self-signed certificate, turn on **Allow insecure connections**.
6. Select **Continue**, then **Start import**.

## What comes across

| In MediaTracker                                                    | In Ryot                                   |
| ------------------------------------------------------------------ | ----------------------------------------- |
| Seen history                                                       | Each watch, read or play, with its date   |
| Seen episodes                                                      | Those episodes marked watched             |
| Rating                                                             | A review                                  |
| Lists named after a status, such as **Watchlist** or **Completed** | That status, such as Backlog or Completed |
| Other lists                                                        | Collections with the same names           |

Anything marked seen without a date is left out. Items MediaTracker couldn’t identify, and books it knows by a Goodreads ID, are listed in the import report. Add those in Ryot yourself.