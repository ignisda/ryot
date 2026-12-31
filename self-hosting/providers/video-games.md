# Video games

> Set up IGDB and Giant Bomb so Ryot can search for video games.

Ryot can find video games on [IGDB](https://www.igdb.com) and [Giant Bomb](https://www.giantbomb.com). Both need credentials, and there is no video game provider that works without them. Set up IGDB, because Giant Bomb [doesn’t work at the moment](#giant-bomb).

## IGDB

IGDB belongs to Twitch, so you register an app with Twitch to use it.

1. Create a [Twitch](https://www.twitch.tv) account and sign in.

2. Open the [Twitch developer console](https://dev.twitch.tv/console) and register an application with a unique name.

3. Open the application with **Manage**, generate a new client secret, and copy both the client ID and the client secret.

4. Add them to your server and restart Ryot:

   **docker-compose.yml**

   ```yaml
   environment:
     - RYOT_PLUGIN__RYOT__MEDIA__TWITCH_CLIENT_ID=your-client-id
     - RYOT_PLUGIN__RYOT__MEDIA__TWITCH_CLIENT_SECRET=your-client-secret
   ```

## Giant Bomb

> **Giant Bomb isn't working**
>
> Giant Bomb currently blocks requests from apps like Ryot, so searches and details fail even with a valid key. Use IGDB instead. Games you already added from Giant Bomb stay in your library.

1. Create a [Giant Bomb](https://www.giantbomb.com) account and sign in.

2. Open the [API page](https://www.giantbomb.com/api) and copy your API key.

3. Add it to your server and restart Ryot:

   **docker-compose.yml**

   ```yaml
   environment:
     - RYOT_PLUGIN__RYOT__MEDIA__GIANT_BOMB_API_KEY=your-api-key
   ```