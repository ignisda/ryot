# Configuration

> Configure your Ryot server with environment variables, from the required basics to Ryo, notifications and health checks.

You set up a Ryot server with environment variables: named settings such as `FRONTEND_URL`. Add them under `environment` on the `ryot` service in your Docker Compose file, then restart Ryot. [All parameters](#all-parameters) at the end of this page lists every one.

## How settings work

* Ryot reads its settings when it starts, so restart it after every change.
* If a value is wrong, Ryot usually won’t start. Its logs name the setting to fix.
* Some settings go together: the three single sign-on settings, the three email settings, and the address and model for Ryo. Set all of them or none, or Ryot won’t start.
* If some of the S3 settings are missing, Ryot starts but keeps files on the local volume. See [File storage](/self-hosting/file-storage#s3-compatible-storage).
* Settings marked **Secret** below are passwords and keys. Keep them out of screenshots and shared files.

## The essentials

Set the three required variables before you start Ryot. The others are optional.

| Variable                    | What it does                                                                                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`              | **Required.** The PostgreSQL connection string, such as `postgres://postgres:postgres@ryot-db:5432/postgres`.                                                                       |
| `FRONTEND_URL`              | **Required.** The exact address you open Ryot at, such as `https://ryot.example.com`. Nothing after the domain or port. Without it Ryot won’t start.                                |
| `SERVER_ADMIN_ACCESS_TOKEN` | **Required.** A long random secret you enter to open Server administration, where you manage accounts. Generate one with `openssl rand -hex 32`. Do not change it later; see below. |
| `TZ`                        | The server’s time zone, used for daily tasks, such as `Europe/Amsterdam`. Default: `Etc/GMT`.                                                                                       |
| `USERS_ALLOW_REGISTRATION`  | Set to `false` to stop new people from creating accounts. Default: `true`.                                                                                                          |
| `DISABLE_TELEMETRY`         | Set to `true` to turn off optional usage analytics. See [Telemetry](/self-hosting/telemetry).                                                                                       |

> **Keep your admin access token**
>
> Changing `SERVER_ADMIN_ACCESS_TOKEN` after setup signs everyone out, can lock out people who use two-factor authentication, and breaks existing file links. Stored files and plugin settings are not affected.

Other topics have their own pages:

* Where uploaded files are kept: [File storage](/self-hosting/file-storage).
* Sign-in with an external provider: [Authentication](/self-hosting/authentication).
* Running behind a reverse proxy, memory and logs: [Deployment](/self-hosting/deployment).
* Pro features: [Ryot Pro](/self-hosting/pro-key).

## Metadata providers and plugin settings

Some online databases, such as TMDB for movies and shows, need a key before Ryot can search them. Each has a step-by-step guide under [Metadata providers](/self-hosting/providers).

Settings for the plugins that come with Ryot follow one naming pattern:

```text
RYOT_PLUGIN__<PUBLISHER>__<NAME>__<SETTING>
```

For the Media plugin, every setting starts with `RYOT_PLUGIN__RYOT__MEDIA__`, such as `RYOT_PLUGIN__RYOT__MEDIA__TMDB_ACCESS_TOKEN`.

Plugins you install yourself don’t read these settings. Set them up in the plugin’s own settings instead.

## Ryo providers

Ryo, Ryot’s built-in assistant, needs an AI service. You can set one up for everyone on the server, and each person can also add their own. Chatting with Ryo needs [Ryot Pro](/self-hosting/pro-key).

The service must offer OpenAI’s Responses API, an OpenAI-compatible Chat Completions API or the Anthropic Messages API, with streaming and tool calling. For OpenAI itself, choose the `openai` API. For Anthropic, use a Claude model that supports adaptive thinking.

### Set a server-wide default

| Variable                             | What to set                                                                                                                                                                                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SERVER_ASSISTANT_API`               | Optional. `openai`, `openai-compatible` or `anthropic`. Default: `openai-compatible`.                                                                                                                                                                      |
| `SERVER_ASSISTANT_BASE_URL`          | The API address. For OpenAI use `https://api.openai.com/v1`; for other OpenAI-compatible APIs include the prefix, such as `http://192.168.1.20:11434/v1`; for Anthropic use `https://api.anthropic.com`, without `/v1`. No credentials, query or fragment. |
| `SERVER_ASSISTANT_MODEL`             | The model name your provider uses.                                                                                                                                                                                                                         |
| `SERVER_ASSISTANT_API_KEY`           | Optional. The API key, if your provider needs one.                                                                                                                                                                                                         |
| `SERVER_ASSISTANT_CONTEXT_WINDOW`    | Optional. The model’s context window in tokens. Default: 496,000.                                                                                                                                                                                          |
| `SERVER_ASSISTANT_MAX_OUTPUT_TOKENS` | Optional. The most tokens the model may write in one reply. Default: 32,000. It must be smaller than the context window.                                                                                                                                   |
| `SERVER_ASSISTANT_IMAGE_INPUT`       | Optional. Set to `true` if the model accepts images, such as captures of plugin previews. Default: `false`.                                                                                                                                                |

Set the base URL and the model together, or neither. Set the context window to your model’s, so Ryo knows when to summarize long conversations: Claude Opus 5.5, Sonnet 5.5 and Haiku 5.5 take 1,000,000 tokens, and Claude Haiku 4.5 takes 200,000.

### Let people use their own provider

Each person can add their own in **Settings**, under **Ryo**; see [Connect an AI provider](/concepts/ryo#connect-an-ai-provider). Their own service replaces yours completely and never uses your key.

### Use a model running on your own network

Local model servers without a key work too. Ryot normally refuses to connect to your own network, so allow the model server’s address with `SERVER_EGRESS_ALLOWED_NETWORKS` (see [below](#private-network-access)):

**docker-compose.yml**

```yaml
services:
  ryot:
    environment:
      - SERVER_ASSISTANT_BASE_URL=http://192.168.1.20:11434/v1
      - SERVER_ASSISTANT_MODEL=your-model
      - SERVER_EGRESS_ALLOWED_NETWORKS=192.168.1.20/32
```

Use the address of the machine the model runs on, even if it’s the same machine as Ryot. In Docker, `localhost` and `127.0.0.1` mean Ryot’s own container.

Personal provider keys are encrypted with a key stored in Ryot’s database; see [The encryption key](/self-hosting/backups#the-encryption-key).

## Notification destinations

Ryot normally only sends notifications to public `https://` addresses. Enter the final address, because Ryot doesn’t follow redirects.

To send notifications to a Gotify, ntfy or Apprise server on your own network, allow its address as described next and restart Ryot. Addresses you allow can use `http://` or `https://`.

## Private network access

To keep your network safe, Ryot normally refuses to connect to addresses on your own network or `localhost`. `SERVER_EGRESS_ALLOWED_NETWORKS` lets it reach the ones you list. Separate them with commas, and add `/32` to a single address, or a range such as `/24` for a whole network:

**docker-compose.yml**

```yaml
services:
  ryot:
    environment:
      - SERVER_EGRESS_ALLOWED_NETWORKS=192.168.1.20/32,192.168.2.0/24
```

* Allow as little as you can, ideally the single address you need.
* This applies to plugins, integrations, notifications, AI services and usage statistics. You don’t need it for your database, S3 storage, email server or single sign-on provider.
* If a name such as `host.docker.internal` points to several addresses, allowing one of them is enough.
* Some special addresses, such as link-local and cloud metadata addresses, are always blocked. Ryot won’t start if you try to allow them.

## Shared pages

Set `FRONTEND_URL` to the address your visitors can reach. If a proxy requires a login, visitors need to get through that proxy too. Keep request bodies out of proxy logs.

Set `SERVER_DISABLE_PUBLICATIONS=true` and restart to block publishing, updates and visits. Owners can still [make a page private](/concepts/sharing#stop-sharing) or delete it.

## Health endpoint

Point your uptime monitor or container health check at:

```text
<FRONTEND_URL>/api/system/health
```

It answers when Ryot is running and can reach its database. It doesn’t answer while Ryot is still starting or upgrading.

## All parameters

Filter variablesFilter by variable or description…

No variables match your filter.

### Application configuration

* `PORT`

  HTTP port the server listens on

  Default: `8000`

* `TZ`

  IANA time zone for scheduled plugin tasks, such as Europe/Amsterdam

  Default: `Etc/GMT`

* `DISABLE_TELEMETRY`

  Disable analytics prompts, collection and daily reporting

  Default: `false`

* `FRONTEND_URL`Required

  Exact origin users browse to; defines OAuth issuer and callbacks. HTTPS strongly recommended

### User account settings

* `USERS_DEMO_ACCOUNT_ID`

  Existing user ID used by the shared interactive demo

* `USERS_ALLOW_REGISTRATION`

  Allow new users to register via email and password

  Default: `true`

* `USERS_DISABLE_LOCAL_AUTH`

  Disable local email/password authentication, requiring OIDC

  Default: `false`

### Server settings

* `SERVER_PRO_KEY`Secret

  Turns on Ryot Pro features

* `SERVER_DISABLE_NOTIFICATIONS`

  Disable delivery of all notifications

  Default: `false`

* `SERVER_DISABLE_PUBLICATIONS`

  Disable publishing and visitor access to shared pages

  Default: `false`

* `SERVER_ADMIN_ACCESS_TOKEN`RequiredSecret

  Secret you enter to open Server administration. Changing it after setup signs everyone out and breaks existing file links

* `SERVER_EGRESS_ALLOWED_NETWORKS`

  Comma-separated CIDR networks that outbound requests from plugins, notifications, and OAuth may reach although they are loopback, private, or otherwise special-purpose, such as 192.168.1.0/24; link-local, metadata, multicast, and unspecified ranges cannot be allowed

### OIDC provider

* `SERVER_OIDC_CLIENT_SECRET`Secret

  Client secret your sign-in provider gave you

* `SERVER_OIDC_CLIENT_ID`

  Client ID your sign-in provider gave you. Set all three OIDC variables or none

* `SERVER_OIDC_ISSUER_URL`

  Address of your sign-in provider, without /.well-known/openid-configuration

### SMTP delivery settings

* `SERVER_SMTP_USER`Secret

  User name for signing in to the email server

* `SERVER_SMTP_PASSWORD`Secret

  Password for signing in to the email server

* `SERVER_SMTP_MAILBOX`

  Name and address Ryot's email is sent from

  Default: `Ryot <no-reply@ryot.io>`

* `SERVER_SMTP_PORT`

  Port your email provider uses for SMTP, usually 465 for implicit TLS or 587 for STARTTLS

  Default: `465`

* `SERVER_SMTP_SERVER`

  Host name of the server that sends Ryot's email. Set the server, user and password together or not at all

* `SERVER_SMTP_SECURE`

  Set true to start with TLS or false to require STARTTLS. By default, Ryot starts with TLS on port 465 and requires STARTTLS on other ports

### Instance default assistant provider

* `SERVER_ASSISTANT_MODEL`

  Provider model identifier

* `SERVER_ASSISTANT_API_KEY`Secret

  Optional provider API key; omit for unauthenticated endpoints

* `SERVER_ASSISTANT_MAX_OUTPUT_TOKENS`

  Most tokens the model may generate in one response. Defaults to 32000

* `SERVER_ASSISTANT_IMAGE_INPUT`

  Whether the model accepts images, such as captures of plugin previews

  Default: `false`

* `SERVER_ASSISTANT_BASE_URL`

  Provider API base URL. For openai-compatible, include its API prefix, such as /v1; for anthropic, omit /v1

* `SERVER_ASSISTANT_CONTEXT_WINDOW`

  Model context window in tokens; Ryo compacts older history before exceeding it. Defaults to 496000

* `SERVER_ASSISTANT_API`

  Provider API: openai for OpenAI's Responses API, openai-compatible for other Chat Completions APIs, or anthropic for the Anthropic Messages API

  Default: `openai-compatible`

### PostgreSQL connection settings

* `DATABASE_URL`RequiredSecret

  PostgreSQL connection string

* `DATABASE_CONNECTION_TIMEOUT_MS`

  Maximum milliseconds to wait when acquiring a PostgreSQL connection from the pool

  Default: `10000`

### Frontend display settings

* `FRONTEND_OIDC_BUTTON_LABEL`

  Label for the OIDC sign-in button

### Scheduler settings

* `SCHEDULER_INFREQUENT_CRON_JOBS_SCHEDULE`

  Cron expression used by plugin crons assigned to the infrequent tier

  Default: `0 0 * * *`

* `SCHEDULER_DISABLE_DISPATCHERS`

  Disable automatic scheduler dispatchers (the frequent/infrequent cron tiers and plugin manifest crons)

  Default: `false`

* `SCHEDULER_FREQUENT_CRON_JOBS_SCHEDULE`

  Interval phrase for the frequent cron tier; runs are aligned to interval boundaries rather than to process start time

  Default: `every 5 minutes`

### S3-compatible and local file storage

* `FILE_STORAGE_S3_BUCKET_NAME`

  Bucket that holds uploaded files

* `FILE_STORAGE_S3_REGION`

  Region of the bucket, if your storage provider needs one

* `FILE_STORAGE_S3_SECRET_ACCESS_KEY`Secret

  Secret of the same access key

* `FILE_STORAGE_S3_ACCESS_KEY_ID`Secret

  ID of an access key that can read and write the bucket

* `FILE_STORAGE_S3_URL`

  Address of your S3-compatible storage. Files go to S3 only when the URL, bucket name, access key ID and secret access key are all set

* `FILE_STORAGE_USER_QUOTA_MIB`

  Permanent storage each user may hold, counting stored files and uploads in progress; 0 removes the limit

  Default: `10240`

### OpenTelemetry Protocol export settings

* `OTEL_EXPORTER_OTLP_ENDPOINT`

  Base URL for OTLP logs, traces, and metrics export

* `OTEL_EXPORTER_OTLP_HEADERS`Secret

  Comma-separated key=value headers sent with OTLP exports, such as the API token a hosted collector requires

### Server log output settings

* `SERVER_LOG_LEVEL`

  Minimum log level for file and OTLP logs; console logs always use info

  Default: `info`

### Rotating structured log file settings

* `SERVER_LOG_FILE`

  File path for rotating structured logs

  Default: `./logs/ryot.log`

* `SERVER_LOG_ROTATION_SIZE`

  Maximum active log file size before rotation, such as 10M

  Default: `10M`

* `SERVER_LOG_ROTATION_INTERVAL`

  UTC interval between log rotations, such as 1d

  Default: `1d`

### Umami analytics settings

* `UMAMI_HOST_URL`

  Origin of the Umami instance that receives analytics events

* `UMAMI_WEBSITE_ID`

  Umami website identifier reported alongside analytics events

### Automation lifecycle limits and retention

* `AUTOMATIONS_MAX_DEPTH`

  Maximum causal chain depth (1–64)

  Default: `8`

* `AUTOMATIONS_MAX_RUNS`

  Maximum runs per root execution (1–10000)

  Default: `100`

* `AUTOMATIONS_RETRY_WINDOW_DAYS`

  Executable and configuration retention in days (1–90)

  Default: `7`

* `AUTOMATIONS_BATCH_MAX_ITEMS`

  Maximum items in one batch change trigger (1–1000)

  Default: `200`

* `AUTOMATIONS_HISTORY_RETENTION_DAYS`

  Automation history retention in days (1–365), at least the retry window

  Default: `30`

### Media plugin

* `RYOT_PLUGIN__RYOT__MEDIA__ANILIST_CLIENT_ID`

  Client ID for AniList accounts

* `RYOT_PLUGIN__RYOT__MEDIA__METRON_USERNAME`

  Username used to access Metron metadata

* `RYOT_PLUGIN__RYOT__MEDIA__TRAKT_CLIENT_ID`

  Client ID used to import data from Trakt

* `RYOT_PLUGIN__RYOT__MEDIA__SPOTIFY_CLIENT_ID`

  Client ID for Spotify metadata & accounts

* `RYOT_PLUGIN__RYOT__MEDIA__TVDB_API_KEY`Secret

  API key used to access TVDB metadata

* `RYOT_PLUGIN__RYOT__MEDIA__MAL_CLIENT_ID`

  Client ID used to access MyAnimeList metadata

* `RYOT_PLUGIN__RYOT__MEDIA__METRON_PASSWORD`Secret

  Password used to access Metron metadata

* `RYOT_PLUGIN__RYOT__MEDIA__TMDB_ACCESS_TOKEN`Secret

  Access token used to access TMDB metadata

* `RYOT_PLUGIN__RYOT__MEDIA__HARDCOVER_API_KEY`Secret

  API key used to access Hardcover metadata

* `RYOT_PLUGIN__RYOT__MEDIA__ANILIST_CLIENT_SECRET`Secret

  Client secret for AniList accounts

* `RYOT_PLUGIN__RYOT__MEDIA__GIANT_BOMB_API_KEY`Secret

  API key used to access Giant Bomb metadata

* `RYOT_PLUGIN__RYOT__MEDIA__GOOGLE_BOOKS_API_KEY`Secret

  API key used to access Google Books metadata

* `RYOT_PLUGIN__RYOT__MEDIA__LISTENNOTES_API_KEY`Secret

  API key used to access Listen Notes metadata

* `RYOT_PLUGIN__RYOT__MEDIA__SPOTIFY_CLIENT_SECRET`Secret

  Client secret for Spotify metadata & accounts

* `RYOT_PLUGIN__RYOT__MEDIA__TWITCH_CLIENT_ID`

  Client ID used to access IGDB metadata

* `RYOT_PLUGIN__RYOT__MEDIA__TWITCH_CLIENT_SECRET`Secret

  Client secret used to access IGDB metadata

* `RYOT_PLUGIN__RYOT__MEDIA__TMDB_URL`

  Address used instead of api.themoviedb.org, such as a proxy's

* `RYOT_PLUGIN__RYOT__MEDIA__PROGRESS_UPDATE_THRESHOLD_HOURS`

  Hours used to debounce repeated completion updates

  Default: `2`