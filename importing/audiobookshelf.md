# Audiobookshelf

> Import the audiobooks, ebooks and podcast episodes you have finished in Audiobookshelf.

Bring over everything you’ve finished in Audiobookshelf: audiobooks, EPUB ebooks and podcast episodes. Each item is also added to a collection named after its Audiobookshelf library. Audiobookshelf doesn’t say when you finished, so audiobooks and ebooks come across without a date, and podcast episodes are dated to when you import them. Items you’re still listening to aren’t imported.

To keep books and podcasts you’re still listening to in step from now on, set up the [Audiobookshelf integration](/integrations/audiobookshelf).

## Before you start

* You need your Audiobookshelf address and an API token for your Audiobookshelf user. The [Audiobookshelf docs](https://api.audiobookshelf.org/#authentication) show where to find the token.
* Use Audiobookshelf’s **Match** feature on your items first. Ryot can only recognize audiobooks with an Audible ASIN, ebooks with an ISBN and podcasts with an iTunes ID.

> **Servers on your own network**
>
> If Audiobookshelf runs on your home network, on the same machine as Ryot or in another container, allow its network first, as described in [Private network access](/self-hosting/configuration#private-network-access). Otherwise Ryot refuses to connect to it.

## Import your finished items

1. In Ryot, open **Settings**, then **Import data**. Select **Start an import** and choose **Audiobookshelf**.
2. Enter your Audiobookshelf address under **Server URL** and your token under **API key**.
3. If your Audiobookshelf server uses a self-signed certificate, turn on **Allow insecure connections**.
4. Select **Continue**, then **Start import**.

## If something goes wrong

**“This entry has no ID Ryot can match to a title.”** Match the item in Audiobookshelf, or add it in Ryot yourself.

**Some finished podcast episodes are missing.** Audiobookshelf deleted them, or they have no episode number, so they can’t be imported. Mark them finished in Ryot yourself.

**“No season or episode number could be found for the show.”** Ryot found no finished episode with a number in that podcast. If you haven’t finished any, ignore this.