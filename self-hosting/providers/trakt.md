# Trakt

> Set up a Trakt client ID so people can import a Trakt profile or a public Trakt list.

Trakt is not a search provider in Ryot, but the [Trakt import](/importing/trakt) can read straight from Trakt. Importing a Trakt **profile** or a public **list** needs a Trakt client ID. Importing a downloaded Trakt **export file** does not. Every Trakt import also needs [TMDB](/self-hosting/providers/movies-and-shows).

## Trakt

1. Create a [Trakt](https://trakt.tv) account and sign in.

2. Open [Your API Apps](https://trakt.tv/oauth/applications) in your account settings and create a new application. The redirect URI can be any valid URL; Ryot does not use it.

3. Save the application and copy its **Client ID**.

4. Add it to your server and restart Ryot:

   **docker-compose.yml**

   ```yaml
   environment:
     - RYOT_PLUGIN__RYOT__MEDIA__TRAKT_CLIENT_ID=your-client-id
   ```

Trakt can stop accepting an app, for example when the account that owns it no longer meets Trakt’s rules for apps. Profile and list imports then fail with “Trakt didn’t let Ryot read this”, and the app’s page on Trakt says what to do.