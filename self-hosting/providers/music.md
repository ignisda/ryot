# Music

> Set up Spotify for music searches, Spotify imports and the Spotify integration.

[MusicBrainz](https://musicbrainz.org) and YouTube Music work without any setup. Add Spotify to search its catalog, to import your Spotify listening history, or to use the Spotify integration.

## Spotify

1. Create a [Spotify](https://www.spotify.com) account and sign in.

2. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and create an app.

3. Accept Spotify’s terms and save the app.

4. Open the app’s settings and copy its **Client ID** and **Client secret**.

5. Add them to your server and restart Ryot:

   **docker-compose.yml**

   ```yaml
   environment:
     - RYOT_PLUGIN__RYOT__MEDIA__SPOTIFY_CLIENT_ID=your-client-id
     - RYOT_PLUGIN__RYOT__MEDIA__SPOTIFY_CLIENT_SECRET=your-client-secret
   ```

The [Spotify integration](/integrations/spotify) uses the same Spotify app but needs a specific redirect URI; for searching and imports alone, any valid URL works.