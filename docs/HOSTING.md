# Running and hosting Relyk Chains

This is the reference for whoever installs and runs Relyk Chains: every
command-line option, Docker, backups, sharing it with a team, sign-in,
integrations and building it from source. The HTTP API is in
[API.md](API.md).

Nothing is downloaded at install or run time. The server is one program file
with the page built in, and the page uses system fonts and no outside scripts.
Plans, every saved version and a field-level change log live in one SQLite
file, `planner.db`.

Contents:

- [Run it on one computer](#run-it-on-one-computer)
- [Options](#options)
- [Run it in Docker](#run-it-in-docker)
- [Backups](#backups)
- [Sharing it with a team](#sharing-it-with-a-team)
- [Integrations](#integrations)
- [Building it from source](#building-it-from-source)
- [Team server with Keycloak sign-in, step by step](KEYCLOAK.md)

## Run it on one computer

1. **Download** the file for your machine from a release (or build them with
   `bun run build`; they land in `dist/` with `SHA256SUMS`). On an air-gapped
   network, carry the one file across on a USB stick. Nothing else is needed:
   no runtime, no packages.

   | Machine | File |
   |---|---|
   | Linux (Intel/AMD, ARM) | `relyk-chains-linux-x64`, `relyk-chains-linux-arm64` |
   | Windows | `relyk-chains-windows-x64.exe` |
   | macOS (Apple silicon, Intel) | `relyk-chains-darwin-arm64`, `relyk-chains-darwin-x64` |

2. **Check** it, if you like: `sha256sum -c SHA256SUMS --ignore-missing`
   (Windows: `certutil -hashfile relyk-chains-windows-x64.exe SHA256`).
3. **Run** it:

   ```sh
   ./relyk-chains-linux-x64 --open            # Linux; macOS: ./relyk-chains-darwin-arm64 --open
   relyk-chains-windows-x64.exe --open        # Windows (or double-click it, then open http://localhost:8080)
   ```

   It prints the address and, with `--open`, opens it in your browser:
   http://localhost:8080.

Plans are saved in `planner.db` in the `--data` folder (by default a `data`
folder next to the program). Data folders from every earlier version,
including the first one (`planner.db`, `secrets.json`, `backups/`), open as
they are. On macOS, a file copied from another machine may need
`xattr -d com.apple.quarantine <file>` before it will start. Relyk Chains
always runs as a server you open in a browser; opening a file from disk is no
longer supported.

To keep it running in the background, starting by itself:

- **Linux**: `deploy/relyk-chains.service` (systemd, system or user; steps inside).
- **Windows**: `deploy/install-windows-task.bat`, next to the `.exe` (Task Scheduler, no admin).
- **macOS**: `deploy/com.relyk.chains.plist` (launchd; steps inside).

## Options

Flags go after the program's name; each but `--open` has an environment
variable too. `--help` lists them.

| Flag | Variable | Default | What it does |
|---|---|---|---|
| `--port` | `PLANNER_PORT` | `8080` | Port to listen on |
| `--host` | `PLANNER_HOST` | `127.0.0.1` | `0.0.0.0` lets other machines connect |
| `--data` | `PLANNER_DATA` | `data` next to the program | Folder that holds `planner.db` |
| `--coalesce` | `PLANNER_COALESCE_SECONDS` | `120` | Autosaves from one person within this many seconds of the version's first save are grouped into one version |
| `--files-max-mb` | `PLANNER_FILES_MAX_MB` | `1024` | Most megabytes of item attachments the whole server keeps, across all plans (each file is up to 5 MB, each plan up to 50 MB); `0` turns uploads off. Attachments live in `planner.db`, so every backup grows with them |
| `--backups` | `PLANNER_BACKUPS` | `14` | Daily copies of `planner.db` to keep in `<data>/backups/` (`planner-YYYY-MM-DD.db`); `0` turns them off |
| `--allowed-hosts` | `PLANNER_ALLOWED_HOSTS` | *(none)* | Comma list of extra host names the server answers to, such as the name a reverse proxy serves it under. IP addresses, `localhost` and this machine's own name always work; `*` turns the host check off |
| `--open` | | off | Open the app in the default browser |
| `--integrations` | `PLANNER_INTEGRATIONS=1` | off | Allow calls to other systems: live links to Jira, GitHub and GitLab, calendar sync, and chat and webhook posts (see *Integrations*). Without it the server never calls another system |
| `--integrations-admin-token` | `PLANNER_INTEGRATIONS_ADMIN_TOKEN` | *(none)* | Required with `--integrations` (16+ characters; the server won't start without it). Changing integration settings, including turning writing on, needs this token. Prefer the environment variable or the file below: a flag shows in every local user's process list, and the server warns when it gets one |
| `--integrations-admin-token-file` | `PLANNER_INTEGRATIONS_ADMIN_TOKEN_FILE` | *(none)* | Read the admin token from this file instead (keep it `chmod 600`) |
| `--integrations-pull-timeout` | `PLANNER_INTEGRATIONS_PULL_TIMEOUT` | `120` | Seconds one sync may take in total before the server gives up on it |
| `--integrations-sync-gap` | `PLANNER_INTEGRATIONS_SYNC_GAP` | `30` | Seconds between two *Sync now* presses for the same issues |
| `--timezone` | `PLANNER_TZ` | *(this machine's)* | The time zone that decides what today is, for everyone, so people in other zones see the same day. An IANA name such as `America/New_York` or `UTC`; an unknown name stops the server |
| `--trust-user-header` | `PLANNER_USER_HEADER` | *(none)* | Take each person's name from this header, set by a sign-in proxy (such as `Remote-User`), instead of *Your name*. See *Sign-in through a proxy* |
| `--users` | `PLANNER_USERS` | *(none)* | With `--trust-user-header`: a JSON file that gives sign-in names a display name |
| `--sign-out-url` | `PLANNER_SIGN_OUT_URL` | *(none)* | With `--trust-user-header`: the sign-in proxy's sign-out address, such as `/oauth2/sign_out`. The menu under your name then has **Sign out** |
| `--groups-header` | `PLANNER_GROUPS_HEADER` | *(none)* | With `--trust-user-header`: a header from the same proxy with each person's groups, such as `X-Forwarded-Groups`, so an admin can map a group to a team in *People & teams*. The proxy must replace any copy a browser sends |
| `--name-header` | `PLANNER_NAME_HEADER` | *(none)* | With `--trust-user-header`: a header from the same proxy with each person's display name, such as `X-Forwarded-Name`, used unless a name is set in *People & teams* |
| `--admins` | `PLANNER_ADMINS` | *(none)* | With a sign-in: comma list of sign-in ids that are always admins of people and teams, such as `alice@agency.mil,bob@agency.mil`. See *People and teams* |
| `--local-accounts` | `PLANNER_LOCAL_ACCOUNTS=1` | off | Built-in sign-in with a name and password, alone or beside a sign-in proxy. See *Built-in sign-in* |
| `--trusted-proxies` | `PLANNER_TRUSTED_PROXIES` | *(none)* | With `--trust-user-header`: comma list of the proxy's IP addresses; the header is believed only from them. Required with both `--trust-user-header` and `--local-accounts` |
| `--demo-users` | `PLANNER_DEMO_USERS=1` | off | For review and tests only: switch between sample people without a sign-in proxy. See *Demo sign-in* |
| `--modules-off` | `PLANNER_MODULES_OFF` | *(none)* | Comma list of modules to lock off, such as `calendar`. A locked module is hidden for everyone and an admin can't turn it on in *Settings > Modules*; its data is kept. Without the flag every module is on until an admin turns it off there |

The *Variable* column is the environment variable that does the same as the
flag; a flag wins over its variable.

## Run it in Docker

```sh
docker compose up -d --build     # http://localhost:8080
```

The image is `debian:bookworm-slim` plus the Linux binary (compiled in a
first `oven/bun` stage, for amd64 or arm64), running as a non-root user. Data lives in the `planner-data` volume (the name is from before
the rename, so existing data carries over). On an air-gapped network:

1. On a connected machine: `docker build -t relyk-chains:1.0.0 .` then `docker save relyk-chains:1.0.0 -o relyk-chains.tar`.
2. Carry `relyk-chains.tar` across and run `docker load -i relyk-chains.tar`.
3. `docker run -d --restart unless-stopped -p 127.0.0.1:8080:8080 -v planner-data:/data --name relyk-chains relyk-chains:1.0.0`

No Docker build on the connected side? The binary alone does the same job;
see *Run it on one computer*.

For a team server, publish the port on every interface and tell the server the
name people will type. Inside the container it can't see the host machine's
name, so without this it answers only to IP addresses and `localhost`, and
refuses everything else with "403 Forbidden":

```sh
PLANNER_ALLOWED_HOSTS=planner.corp docker compose up -d   # after changing ports to "8080:8080"
docker run -d ... -p 8080:8080 -e PLANNER_ALLOWED_HOSTS=planner.corp ...   # same with docker run
```

## Backups

The server copies `planner.db` to `<data>/backups/planner-YYYY-MM-DD.db` at
startup and then hourly if today's copy is missing, keeping the newest 14
(`--backups`). To make one by hand, copy `planner.db` while the server is
stopped, or use *Settings* > *Plans and storage* > *Back up every plan* while it runs. In Docker:
`docker cp relyk-chains:/data/planner.db ./relyk-chains-backup.db`.
Item attachments are stored inside `planner.db`, so each daily copy holds them
too: with the default caps, uploads can add up to `--files-max-mb` (1 GB) to
`planner.db` and to each of the backups kept. Lower `--files-max-mb` or
`--backups` if disk space is tight.
Tracker tokens, the webhook's address and token, and people's secret calendar
addresses are not in `planner.db` or its backups but in `<data>/secrets.json`;
copy that too when moving or restoring the data folder. Without it an admin has
to type the tokens again and everyone has to paste their calendar address again.

## Sharing it with a team

**With Keycloak?** [Team server with Keycloak sign-in, step by step](KEYCLOAK.md) walks through one shared server with Keycloak sign-in, with systemd
units, backups and upgrades. To try it on a laptop first, see
[deploy/keycloak-demo](../deploy/keycloak-demo/README.md).

The data already records who made each change, and saves check for conflicts:
if someone else saved first, you choose to load their copy or keep yours (both
stay in history). To share it:

1. Run with `--host 0.0.0.0` (or change the compose port to `"8080:8080"`).
2. Put it behind your usual reverse proxy for TLS, and give people a sign-in:
   a sign-in proxy (next sections) or *Built-in sign-in*. Without either it
   trusts the name each person enters. Start the server with `--allowed-hosts <the name people type>` (for
   example `--allowed-hosts planner.corp`), or it will refuse requests that
   arrive under that name.

### Demo sign-in

To try sign-in and team features without a sign-in proxy (on a review server,
in tests or on your own machine), start the server with `--demo-users` (or
`PLANNER_DEMO_USERS=1`). The server then acts as if a proxy were in front of
it, with five sample people: an admin, a project manager, two members of the
sample team "Data platform", and one person not on a team yet.

- *Signed in as* at the foot of the sidebar switches between them. Your changes
  are recorded under the person you picked.
- A banner says *Demo sign-in: anyone can act as anyone. Don't use with real
  data.* That is the point: **never use it with real data**.
- The server refuses to start with both `--demo-users` and
  `--trust-user-header`.
- Tests and scripts pick a person by sending their sign-in id (such as
  `ada@demo.example`) in the `X-Demo-User` header; `/api/health` lists them.

Without the setting none of this exists, and the `X-Demo-User` header is
ignored.

### Sign-in through a proxy

So that History records who really made each change, let the proxy that signs
people in tell the server who they are. Start the server with
`--trust-user-header <header>` (or `PLANNER_USER_HEADER`), naming the header
your proxy sets after sign-in, for example `Remote-User`, `X-Forwarded-User`
or `X-Auth-Request-Email`. Then:

- Every save, version, restore, rename, archive, integration send and change-log
  line is recorded under that header's value. The name typed in the page
  (`X-User`) is ignored.
- A request without the header, or with it twice, gets 401 instead of being
  saved as anonymous; so does one whose header holds a comma followed by a
  space (that is how two copies arrive). `/api/health` still answers, for
  health checks.
- *Your name* at the foot of the sidebar shows the signed-in name and can't be
  edited.
- With `--sign-out-url /oauth2/sign_out` (or `PLANNER_SIGN_OUT_URL`), the menu
  under your name has **Sign out**, which goes to that address on the proxy.
  [Keycloak's step 4](KEYCLOAK.md#4-the-two-commands) shows how to make it end the
  Keycloak session too.

Sign-in names are shown as the proxy sends them. To show `alex@agency.mil` as
"Alex Kim", pass `--users users.json` (or `PLANNER_USERS`) with one entry per
person; capitals in the sign-in name don't matter, and anyone not listed keeps
their sign-in name. Restart the server after changing the file.

Or let the proxy send names: with `--name-header X-Forwarded-Name` (or
`PLANNER_NAME_HEADER`), each person's display name comes from that header when
they sign in, and follows changes there. A name set in *People & teams* (or in
`--users`) wins over it. [Show people by their name from Keycloak](KEYCLOAK.md#show-people-by-their-name-from-keycloak-optional)
 shows the oauth2-proxy settings for Keycloak.

#### Signing in with GitLab

People can sign in with their GitLab account without anything new in Chains:
put oauth2-proxy in front of it with its GitLab provider instead of Keycloak.
GitLab is an OpenID Connect provider on every tier, on GitLab.com and
self-managed alike. Chains itself never talks to GitLab for sign-in and never
holds a GitLab sign-in secret.

1. In GitLab, add an application (your avatar > *Edit profile* > *Applications*,
   or a group's or the admin area's *Applications*). Redirect URI
   `https://chains.corp/oauth2/callback`; scopes `openid`, `profile` and
   `email`, plus `read_api` if you restrict sign-in to a project. Keep it
   *Confidential*.
2. Follow [the Keycloak guide](KEYCLOAK.md) from step 2, but start
   oauth2-proxy with the GitLab provider:

   ```sh
   oauth2-proxy \
     --provider=gitlab \
     --oidc-issuer-url=https://gitlab.corp \
     --client-id=<application id> \
     --scope="openid profile email" \
     --gitlab-group=acme \
     --redirect-url=https://chains.corp/oauth2/callback \
     --upstream=http://127.0.0.1:8080/ \
     --email-domain='*'
   ```

   `--oidc-issuer-url` is your GitLab's own address (`https://gitlab.com` for
   GitLab.com). `--gitlab-group` lets in only members of that group. **On GitLab.com
   it is required** (or a real `--email-domain=agency.mil` instead of `'*'`):
   without it anyone with a GitLab.com account can sign in. Leave it out only
   on a self-managed GitLab whose users are all people you trust with Chains. The client secret goes in the
   environment as in Keycloak's step 3, and the TLS, cookie and sign-out options
   as in its step 4. Chains keeps `--trust-user-header X-Forwarded-Email`.
3. If you already run Keycloak, you can instead add GitLab to Keycloak as an
   identity provider and leave the rest of the Keycloak setup unchanged.

GitLab's guide: [GitLab as an OAuth 2.0 provider](https://docs.gitlab.com/integration/oauth_provider/);
oauth2-proxy's: [GitLab provider](https://oauth2-proxy.github.io/oauth2-proxy/configuration/providers/gitlab).

### Built-in sign-in

When there is no sign-in proxy, or Keycloak may be down, start the server with
`--local-accounts` (or `PLANNER_LOCAL_ACCOUNTS=1`). People then sign in on
Relyk Chains' own sign-in page with a username and a password.

1. **First admin.** On a new server nobody has a password yet. The server
   prints a setup code such as `K7QM-3XPA` when it starts and keeps it in
   `setup-code.txt` in its data folder; a restart keeps the same code. Open the
   page, enter the code, your username, your name and a password: you are the
   first admin. The code then stops working and the file is deleted.
2. **Everyone else.** In *Settings > People & teams*, an admin (or a team's PM,
   for their own team) uses *Add person* with a temporary password and tells
   them it. At their first sign-in they pick their own.
3. **Forgotten passwords.** An admin or their PM opens the person's details and
   sets a new temporary password; *Turn off password sign-in* takes it away.
   Either signs them out everywhere. A new temporary password works at once,
   even for someone who had to wait after too many wrong passwords. People
   change their own password from the menu under their name. A PM may do this
   only for the members of their team:
   never for an admin, another PM, someone `--admins` lists or someone who signs
   in through the proxy; only an admin may. Likewise only an admin can add an
   account whose username `--admins` lists. Usernames are matched without case.
   The password of the only admin who can still sign in can't be turned off:
   give another admin a password first, so the server always has someone to
   manage people, modules and access. For the same reason that admin can't be
   made a PM or a Member until another admin can sign in. Turning off the last
   password on the server reopens setup: the server makes a new setup code, so
   whoever reads its console or data folder can make an admin.

Passwords are stored only as argon2id hashes in `planner.db`; sessions last 30
days from their last use, and never more than 90 days from sign-in, and live in
an HttpOnly cookie; after 10 wrong passwords for one name, or 30 from one
address, sign-in waits 15 minutes. The per-name wait doesn't apply to an address
that signed in to that name in the last week, so someone guessing can't lock its
owner out. Serve it over TLS (the reverse proxy's `X-Forwarded-Proto: https`
marks the cookie Secure; with `--trusted-proxies` it is always Secure), since a
password crosses the network at each sign-in. Behind `--trusted-proxies` the
address counted is the last one the proxy adds to `X-Forwarded-For`.

**Beside a sign-in proxy.** With both `--trust-user-header` and
`--local-accounts`, name the proxy's addresses in `--trusted-proxies` (such as
`127.0.0.1` when it runs on the same machine). Requests through the proxy are
signed in by its header as before; anyone who reaches the server directly, for
example while Keycloak is down, gets the sign-in page instead. A person is the
same in both ways when their username matches their Keycloak sign-in id. The
first time the proxy signs in a name that was made here with a password, that
password is turned off and its sessions end, so only the proxy signs them in;
an admin can still give them one. The server refuses to start
with both and no `--trusted-proxies`, since anyone reaching it directly could
otherwise send the header.

### AI access

An AI assistant, or any script, can work in Relyk Chains as one of its people:
*"what time off do I have in January?"*, *"move it a week later"*, *"what's
blocked in the Q1 plan?"*, *"mark 2.3.1 done and push 2.3.2 a week"*. It signs in
with an **access token** that person makes in *Settings > Access tokens*, and
connects to the **MCP address**, where Relyk Chains offers it tools (the list
is in [API.md](API.md#the-mcp-endpoint-and-its-tools)). Relyk Chains never
calls the AI: the AI app calls Relyk Chains, so no outside call is added.

It works behind any sign-in: built-in sign-in, a sign-in proxy such as
Keycloak with oauth2-proxy, or both. Without a sign-in there are no people to
act as, so there is no AI access.

**What to know before turning it on**

- **A token can do everything its owner can.** An admin's token is as powerful
  as the admin. It can never make or revoke tokens, sign in, set a password or
  turn this module on or off.
- **Where the model runs decides where your data goes.** With a model on your
  own machine or network, nothing the tools return leaves it. With a cloud
  model, everything the tools return (plans, people's names, their time off,
  notes) goes to that vendor. On an air-gapped network the model has to run
  inside it.
- **On one machine** (`localhost`) plain http is fine. Across a network, serve
  it over TLS, as for built-in sign-in: the token crosses the network on every
  request.
- **One token per app**, with an expiry day unless there's a reason for
  *Never*, made by the least powerful person who can do the job.
- **The AI can get it wrong.** History shows what it did, named
  *Kyler Smith (via token "Open WebUI")*; plan versions can be restored; and
  *Revoke* stops the token at once.

**Turn it on.** An admin turns on *Access tokens* in *Settings > Modules*
(off on every server until then), and may keep it to PMs and admins. That is
the only switch. Whoever runs the server can lock it off for good with
`--modules-off tokens`.

**How a token signs in.** The program sends `Authorization: Bearer <token>`
to `/ext/mcp` (AI apps) or `/ext/api/…` (scripts, the same API as the page).
Only the token says who it is there: the proxy's header, `X-User` and the
session cookie are ignored, and a token never opens the page or `/api/`. A
token works through its expiry day in the server's `--timezone`, and stops
when it is revoked, when its owner hasn't signed in to the page for 30 days
(using the token doesn't count), when the owner's password sign-in is turned
off, and for everyone at once while the module is off (turning it on again
brings the tokens back). Only its SHA-256 is stored, so a copy of `planner.db`
or a backup opens nothing. Making and revoking tokens show in the audit log,
and an admin can revoke anyone's. After 30 unknown tokens from one address in
15 minutes, that address waits 15 minutes.

#### Everything on one machine: built-in sign-in and a local model

The worked example: Relyk Chains with built-in sign-in, and the AI app and its
model on the same computer, so nothing leaves it. Tried with Relyk Chains
1.0.0, [Ollama](https://ollama.com) 0.40.25, the model Qwen3 8B (`qwen3:8b`)
and [Open WebUI](https://openwebui.com) 0.14.3, on a Mac with 24 GB of memory.

1. **Relyk Chains.** Start it with built-in sign-in, and let Open WebUI's
   container reach it by the name Docker gives this machine:

   ```sh
   ./relyk-chains --local-accounts --allowed-hosts host.docker.internal
   ```

   Make the first admin with the setup code it prints (see
   [Built-in sign-in](#built-in-sign-in)), then turn on *Access tokens* in
   *Settings > Modules*.
2. **A token.** Sign in as the person the AI should act as, open
   *Settings > Access tokens*, click *New token*, name it *Open WebUI*, pick an
   expiry and click *Create*. Copy the token: it is shown only once.
3. **The model.** Install Ollama and fetch the model (about 5 GB; a bigger one,
   `qwen3:14b`, answers better where there is the memory):

   ```sh
   ollama pull qwen3:8b
   ```

4. **Open WebUI**, in Docker, talking to Ollama on this machine:

   ```sh
   docker run -d --name open-webui -p 127.0.0.1:3000:8080 \
     -e OLLAMA_BASE_URL=http://host.docker.internal:11434 \
     -v open-webui:/app/backend/data ghcr.io/open-webui/open-webui:main
   ```

   Open http://localhost:3000 and make its own admin account.
5. **Connect it.** In Open WebUI: *Admin settings > Integrations*, next to
   *Connectors* click **+** and choose **MCP**. URL
   `http://host.docker.internal:8080/ext/mcp` (Relyk Chains' port), Auth
   **Bearer** with the token as the key, Connection ID `chains`. *Verify
   Connection* lists the tools; *Save*.
6. **Use it with the model.** In *Workspace > Models*, edit `qwen3:8b`: tick
   *Relyk Chains* under *Tools*, set *Function Calling* to **Native** and
   *Context Length* to **32768** (both under *Advanced Params*; Ollama loads a
   model with 4096 by default, too few for the tools' descriptions, and the
   model then misses tools), and untick **Builtin Tools** under *Capabilities*:
   Open WebUI's own calendar tool otherwise answers questions about time off
   with its calendar instead of Relyk Chains'. Then, in a new chat with that
   model, ask *"What time off do I have in January?"* and *"Move it one week
   later."* The Calendar shows the move at once, and History names the token
   (*Kyler Smith (via token "Open WebUI")*). For a plan, make the sample plan
   (*Settings > Plans and storage > New sample plan*) and ask *"What's blocked
   in the Sample plan?"*, then *"In the Sample plan, mark 2.1.2 done and push
   2.1.3 a week later."* The plan shows the change, with what it set off (what
   is no longer held up), and History names the token. A model this small now
   and then answers with what it would call instead of calling it; ask again,
   or use a bigger one.

Without Docker, Open WebUI also installs with `pip install open-webui`; then
the URL is `http://localhost:8080/ext/mcp` and `--allowed-hosts` isn't needed.

#### Claude Code

Where a hosted model is allowed: Claude runs at Anthropic, so what it reads
from Relyk Chains (plan names, people, comments) leaves your network. Not for
an air-gapped server; use a local model there, as above. Tried with Relyk
Chains 1.0.0 and Claude Code 2.1.273.

1. Make a token named *Claude* (*Settings > Access tokens*) and copy it.
2. In the folder you use Claude Code in, add Relyk Chains once (its address
   and port, and the token):

   ```sh
   claude mcp add --transport http chains http://localhost:8080/ext/mcp \
     --header "Authorization: Bearer <the token>"
   ```

   `claude mcp list` then shows `chains … ✔ Connected`; `claude mcp remove
   chains` takes it out again.
3. Start `claude` and ask, for example, *"In the Sample plan, what is late or
   blocked?"*, then *"Comment on 2.1.2: checked."* It asks before using a tool
   the first time. The comment shows as *Kyler Smith (via token "Claude")*.

The token is kept in Claude Code's settings on that computer
(`~/.claude.json`); revoke it in *Settings > Access tokens* to cut it off.

#### Behind Keycloak and oauth2-proxy

Everything above applies, plus one rule in the proxy: AI apps and scripts
can't follow a Keycloak sign-in, so oauth2-proxy must let `/ext/` through to
Relyk Chains, which checks the token itself:

```sh
  --skip-auth-route='^/ext/'
```

In a systemd unit the `$` of a rule is written `$$`; this one has none. Every
other address still needs the Keycloak sign-in, and a request to `/ext/` without
a token gets 401 from Relyk Chains, not a redirect to Keycloak. oauth2-proxy
passes `Authorization` through on these routes. A forged `X-Forwarded-Email`
on `/ext/` signs nobody in: Relyk Chains ignores the proxy's header there.
[KEYCLOAK.md](KEYCLOAK.md#ai-access) shows the rule in each command, and the
try-it kit (`deploy/keycloak-demo`) has it. With the kit, the MCP address is
`http://host.docker.internal:4180/ext/mcp`, and Relyk Chains needs
`--allowed-hosts host.docker.internal` as above.

With built-in sign-in beside the proxy (`--local-accounts` with
`--trusted-proxies`), a token works whichever way its owner signs in.

### People and teams

Behind a sign-in proxy (or with *Demo sign-in*), everyone who signs in is added
to a people list, at first with no team; until they're on one, the sidebar
says *Ask your PM to add you to a team*. *Settings > People & teams* lists the
teams, with how many people each has, and everyone's team and role.

- **Admins** add, rename and delete teams and change anyone. Start the server
  with `--admins alice@agency.mil,bob@agency.mil` (or `PLANNER_ADMINS`) so a
  new server has its first admins; listed people stay admins. With nobody
  listed, the only admin who can still sign in can't be made a PM or a Member:
  make another admin first.
- **PMs** manage their own team: add people who have no team yet, remove them,
  set their display name and make them PM or Member, and rename the team.
- **Members** can change their own display name. The display name is shown
  everywhere, History included, instead of the sign-in id.

**Who can open a plan.** A plan starts open: everyone signed in can open,
edit, rename and delete it, as before. Its creator, an admin or the PM of its
team can restrict it under *More > Access…* to the people and teams listed,
each with *Can view*, *Can edit* or *Can manage* (edit, plus change access,
rename, archive and delete). Admins and the plan's creator can always manage
it. Anyone else doesn't see it at all: it is left out of their plan list,
search and export, and its address answers *Plan not found*. A team grant
follows the person's team in *People & teams*, so with `--groups-header` it
follows the Keycloak group mapped to that team (see [KEYCLOAK.md](KEYCLOAK.md)):
move someone to another group and their access moves with them at their next
sign-in. A person's own grant stays until a manager removes it. Without a
sign-in proxy nobody has an identity, so access control is off and every plan
is open to everyone who can reach the server; start the server with a
sign-in proxy before relying on it.

Changes made by others show up within about ten seconds, without reloading. If
two people change the same person or team at once, the second is told who got
there first and sees their version instead of overwriting it. Admins see every
team's recent changes on that page, PMs their own team's.

Each person is in one team. A plan can belong to a team (*Plan settings >
Team*); your team's plans come first in the sidebar. That doesn't stop anyone
from opening a plan. The server checks every change, whatever the page shows.
Without a sign-in, none of this appears.

#### Modules: who can use each one

*Settings > Modules* lists the team tools (the Calendar, Scrum poker,
Retrospectives, Objectives, the Decision log, Risks & issues, the Status
report, Standup, Health check, Ideas and Access tokens). An admin turns each on or off and, in the choice beside its switch, picks who
may use it. PMs and admins always can; the choice is about members:

| Module | Choices | Starts as |
|---|---|---|
| Calendar | none: members get the Team, Week, Month, Year and Workload tabs; Time off is for PMs and admins (the server refuses members), and Capacity is hidden from members | |
| Scrum poker, Retrospectives | Everyone, or PMs and admins only | Everyone |
| Objectives | Members view only (they still cast their confidence vote), or PMs and admins only | Members view only |
| Decision log, Risks & issues | Everyone, or hidden from members (*PMs and admins only*; see below) | Everyone |
| Status report | Everyone, Members view only (members build and print a report but don't save one), or PMs and admins only | Members view only |
| Standup, Health check, Ideas | Everyone, or PMs and admins only | Everyone (Health check starts off) |
| Access tokens | Everyone, or PMs and admins only (members' tokens stop working too) | Everyone, once an admin turns it on (it starts off) |

Scrum poker, Retrospectives, Standup and Objectives each have a *Chat in the
meeting* option under their row, on until an admin turns it off. Chat is kept in the server's memory only and is gone after a
restart; it is never in `planner.db`, a backup or the log.

With *PMs and admins only*, members don't see the module, and the server
refuses them its data (403). The Decision log and Risks & issues are part of
each plan, so there the choice only hides them from members in the page and
Search: the plan itself (a download, an export or a backup) still includes them.
Capacity likewise is only hidden from members. Each change shows in the
team's change log. `--modules-off` still locks a module off for everyone.

*Access tokens* is a module too; see [AI access](#ai-access) for what it does
and how to host it.

```json
{"alex@agency.mil": "Alex Kim", "sam@agency.mil": "Sam Ortiz"}
```

**This is only safe when nobody can reach the server except through the
proxy**, because anyone who can send requests to it directly can put any name
in that header. Keep the server on `--host 127.0.0.1` with the proxy on the same
machine, or behind a firewall or Docker network that lets only the proxy in. The
proxy must also **replace** any copy of the header a browser sends, never pass it
on. Both examples below do that.

nginx with [oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/) on port
4180 (started with `--set-xauthrequest`), and the server started with
`--trust-user-header Remote-User --allowed-hosts planner.corp`:

```nginx
server {
    listen 443 ssl;
    server_name planner.corp;
    # ssl_certificate and ssl_certificate_key here

    location /oauth2/ {
        proxy_pass http://127.0.0.1:4180;
        proxy_set_header Host $host;
    }
    location = /oauth2/auth {
        internal;
        proxy_pass http://127.0.0.1:4180;
        proxy_set_header Host $host;
        proxy_pass_request_body off;
        proxy_set_header Content-Length "";
    }
    location / {
        auth_request /oauth2/auth;
        error_page 401 =403 /oauth2/sign_in;
        auth_request_set $signed_in $upstream_http_x_auth_request_email;
        # Replaces any Remote-User the browser sent; left out when empty, so the server answers 401.
        proxy_set_header Remote-User $signed_in;
        proxy_set_header Host $host;
        proxy_pass http://127.0.0.1:8080;
    }
}
```

Caddy 2.11.2 or later (earlier 2.10 and 2.11 releases let a browser's own copy
of a `copy_headers` header through), with the same oauth2-proxy and server
settings:

```caddy
planner.corp {
    handle /oauth2/* {
        reverse_proxy 127.0.0.1:4180
    }
    handle {
        forward_auth 127.0.0.1:4180 {
            uri /oauth2/auth
            copy_headers X-Auth-Request-Email>Remote-User
            @signin status 401
            handle_response @signin {
                redir * /oauth2/sign_in?rd={scheme}://{host}{uri}
            }
        }
        reverse_proxy 127.0.0.1:8080
    }
}
```

## Integrations

A plan can follow issues in Jira, GitHub or GitLab and stay in step with them,
people can bring in time off from their own calendars, and plan changes can be
posted to a chat channel. These are the only features that talk to another
system, so they are **off until an administrator turns them on**:

```sh
openssl rand -base64 24 > admin-token && chmod 600 admin-token
./relyk-chains-linux-x64 --integrations --integrations-admin-token-file admin-token
```

- **The server makes every call, never the browser.** Without `--integrations`
  it makes none; *Settings* > *Integrations* says how to turn them on.
- **Set it up in *Settings* > *Integrations* > *Jira*** (unlock first, see
  below). Pick the deployment with the tabs, **Cloud** or **Data Center/Server**;
  only that one's fields show and are used. Cloud: your site's
  `https://<site>.atlassian.net` address (typed, there is no default), the
  account's email and an Atlassian API token; it always uses checked https.
  Data Center/Server: your Jira's `https://` base URL and a personal access
  token, plus, for an in-house certificate authority, a CA bundle path on the
  server; *Allow self-signed certificates* and *Allow plain http://* are for
  test setups only. The other tab's values stay saved for switching back. The
  token is kept in `<data>/secrets.json` (readable only by the server's account, and not in
  `planner.db` or its backups) and never sent back to a browser
  (the field only says one is saved). Moving to another host or scheme forgets
  the saved token unless a new one is typed at the same time. *Test connection*
  checks it; it calls the tracker with that token, so like the settings it
  needs the section unlocked with the admin token.
- **On and off.** The switch in each card's head saves at once, except the first
  time: a tracker with no token and no allowed project opens its settings, says
  *Not saved yet*, and is on after *Save*. Off, the card
  is only its head; every setting and the token stay saved, the server makes no
  call for it (no sync, send, test or background check), and switching it back
  on shows them again.
- **Projects plans may follow** is the admin's allow-list (project keys for
  Jira). Plans only see and change issues in those projects: the server wraps
  each plan's JQL as `project in (…) AND (…)`, refuses unbalanced brackets, and
  drops anything else a search returns. Empty means nothing syncs.
- **Read only by default.** *Allow writing back to Jira* lets *Send changes*
  update status, assignee, due date and Blocks links of issues that have a key;
  *Also create issues for new tasks* (needs writing) makes new issues for tasks
  without a key. The card shows **Read only** or **Can write**, or *No token yet*
  or *Nothing allowed yet* while one of those is missing.
- **Link a plan** in *More* > *Plan settings* > *Live sync*: pick Jira and type
  a JQL query. *Sync now* pulls at once (at most every 30 seconds per query; a
  second press while one runs waits for it). What a sync changes goes through Undo and History
  like any edit, with a short summary. One sync stops after two minutes, the
  server follows at most 50 different queries per tracker, and it forgets
  cached results no open plan uses.
- **Check for changes** on the tracker's card is the admin's setting, for every
  plan that follows that tracker: how often the server pulls by itself, from
  every 5 minutes to once a day. It is off by default, so plans then change only
  on *Sync now*. Open plans pick up what a pull changed within a minute.
- **Sending** only reaches issues the plan's own last sync returned, under each
  plan item's own key, and Blocks links only between those issues.
- **Who wins:** Jira decides names, status, assignee and due date (and start
  date when a start date field is set), and adds Blocks links. An issue's
  description fills the item's notes, and mapped custom fields fill theirs,
  only while the plan's value is empty (notes) or still what the last pull
  brought: text you wrote or changed in the plan is never overwritten, and
  *Live sync* says "Description changed in Jira" when Jira changed it too.
  That sentence, and "Kept your unsent …" for a mapped field, are in the toast
  and stay listed in *Plan settings* > *Live sync*, with the tickets the last
  pull didn't return and the mapping warnings, until you press *Dismiss* or
  *Sync now* again; a sync that runs by itself never removes them, only adds
  its issues to the same sentence. What stays true at every sync, such as a
  task that stays Blocked, is listed without *Dismiss* until it changes. The
  list is kept by the browser that applied the pull, for the tracker and scope
  the plan had then.
  Cloud's rich text and Data Center's wiki markup both arrive as plain text
  with light Markdown (headings, lists, code blocks and links). The plan keeps
  what Jira can't hold: steps, link types and lag, pins and where items sit. A
  sync never deletes anything: issues missing from the pull are listed in
  *Live sync* for you to deal with. Local edits to the fields Jira decides are
  replaced at the next pull, so send them first when writing is on. **Blocked
  is the exception:** Jira has no such status category, so a task you mark
  Blocked in the plan stays Blocked until you change its status in the plan or
  the issue is Done in Jira, also when Jira has a Blocked status of its own
  and the issue passes through it. Blocked is never sent, and both *Sync now* and
  *Send changes* name the tasks that are Blocked in the plan only. A Blocked
  that Jira itself brought (a Jira status named like "Blocked") follows Jira,
  as before. GitHub and GitLab are the same.
- **Custom fields** (Jira card, *Custom fields*): each row maps a Jira field,
  by id (`customfield_10042`) or by the name Jira shows, to a plan custom field
  of the type picked (text, number, date or choice). A sync makes the field in
  each linked plan that lacks one of that name and fills it on every item; the
  plan then remembers which field it made, so renaming it there keeps it
  linked. If the plan's field has another type, or Jira has no field of that
  name, that field is skipped with a warning in *Live sync* and the rest still
  syncs. A choice field's choices only grow: values Jira stops using stay in
  the list. *Acceptance criteria* adds that mapping in one click. *Write back*
  (with writing allowed) lets *Send changes* update the field in Jira too.
- Issues map the same way as a Jira CSV import: initiatives become objectives,
  epics features, other issues tasks (sub-tasks join their parent's feature),
  Fix Version the release, *Blocks* an FS link.
- **GitHub** (tabs **GitHub.com** or **Enterprise Server**; GitHub.com always
  calls the fixed `https://api.github.com`, shown read only, while Enterprise
  Server takes its API address, such as `https://github.example.mil/api/v3`,
  and the certificate options): scope `owner/repo`, optionally
  `milestone:Title`. Keys look like `acme/shop#12`. The milestone becomes the
  release, an issue with sub-issues becomes a feature over them, closed is
  Done and an open issue with an "in progress" label is In progress. Sending
  can open or close an issue and set its assignee (a GitHub login); GitHub has
  no due dates, and Blocks links aren't sent.
- **GitLab** (tabs **GitLab.com**, always `https://gitlab.com`, or
  **Self-managed** with its own address and certificate options; token sent as
  `PRIVATE-TOKEN`):
  scope `group/project`, optionally `milestone:Title`. Keys look like
  `acme/shop#12`, epics `acme&2`. Epics (GitLab Premium) become features,
  "blocks" issue links FS links, the milestone the release, the due date the
  due date. Sending sets open or closed, assignee, due date and adds "blocks"
  links.
  - *Linking back from GitLab:* GitLab can't show Chains inside its pages (it has
    no plugins for outside apps). Paste the item's Chains link into the issue
    description instead. Don't use GitLab's *Custom issue tracker* integration
    for this: it replaces the project's own issue links with an outside address
    pattern and has no way to point an issue at a Chains item.
  - *A CI job posting to Chains* is possible but not recommended yet: Chains'
    API saves a whole plan at once (with `base_rev`), so a job would overwrite
    edits made at the same time.
- **GitLab webhook** (#541, optional): checking on a schedule stays the
  default. To have plans follow GitLab sooner, type a secret token under
  *Webhook* in the GitLab card and Save, then in GitLab open the project's
  *Settings* > *Webhooks*, paste the card's *Webhook URL*
  (`https://<your server>/api/integrations/gitlab/hook`) and the same secret
  token, and tick *Issues*, *Merge request* and *Milestone* events (group
  webhooks, on GitLab Premium, work too). GitLab must reach this server over
  the network: sites split across enclaves often can't allow that, and then the
  schedule is the only way. On a self-managed GitLab an administrator must also
  tick *Allow requests to the local network from webhooks and integrations*
  (*Admin* > *Settings* > *Network* > *Outbound requests*) when Chains sits on
  the local network. A call only says "something changed in acme/shop": the
  server then pulls each plan following that project once, a couple of seconds
  after the last call in a burst, through the same allow-list and token as any
  pull. Nothing in the call is stored or followed. Without a token, or without
  `--integrations`, the address answers 404; behind `--allowed-hosts` the host
  GitLab calls must be on the list. GitLab 19's signed webhooks (a signing
  token, `whsec_…`) work with the same field.
- For GitHub and GitLab the allow-list holds `owner/repo` (or `group/project`)
  entries, or an owner or group on its own to allow everything under it
  (`acme` allows `acme/shop` and `acme/tools/cli`, not `acme-labs/x`). Paths
  with `.` or `..` segments or `?`, `#` or `%` are refused when you save, and so
  is anything that isn't a project key on the Jira card.
- **Calendar sync** (#358): lets people bring time off into the Calendar from
  their own Google, Outlook or other calendar. On the card, list the *Allowed
  calendar hosts*, such as `calendar.google.com` or `outlook.office365.com` (a
  host also allows its subdomains; without one, nothing can be turned on), and,
  for an in-house calendar server, a *CA bundle on the server* path. Each person
  then pastes their calendar's secret iCal address themselves
  ([how](GUIDE.md#sync-your-own-calendar)); it needs a sign-in and the Calendar
  module.
  - *What leaves the network:* one read of each saved address, by the server,
    every 3 hours and on *Sync now*, only from hosts on the list. Nothing is
    sent to the calendar.
  - *What is stored:* the address in `secrets.json`, never shown again, since
    anyone holding it can read that calendar. The calendar's events from 30 days
    back to a year ahead, titles included, are kept in `planner.db`, and so in
    its backups; only those that pass the person's filters become time off. A
    removed address takes both away.
  - Turning the card off stops the reading and keeps the addresses.
- **Chat and webhooks** (#415): paste a Slack or Microsoft Teams incoming
  webhook address, or any address that takes a JSON POST, and turn the card on.
  After each save of a plan open to everyone, the server posts who changed it
  and up to 10 of the changes, at most once a minute per plan (later changes
  wait and go in the next post). Restricted plans are never posted, and what
  changed while a plan was restricted is not posted later either: the first
  change of a field after the plan is opened again gives only the new value
  (`old` is null). The body is
  `{text, event: "plan_changed", plan: {id, name}, by, changes, more}`; Slack
  and Teams show `text`. *Send a test message* checks the address. The address
  is a secret kept in `secrets.json`; the page only shows its host, and errors
  name only the host. A post waits at most 15 seconds and reads at most 8 KB of
  reply; a failed post never fails the save.

**Who can change it.** With or without a sign-in, and also for Chains' own
admins, integration settings need a separate admin token of at least 16
characters: `--integrations` without one (from
`PLANNER_INTEGRATIONS_ADMIN_TOKEN`, `--integrations-admin-token-file` or
`--integrations-admin-token`) won't start. An install that already used
integrations with a shorter token keeps working with that token, with a warning;
a new or changed token must be 16 or more. Settings that send data out
of the network (address, token, allowed projects, certificates, writing) can
only be changed by whoever runs the server: the bar at the top of *Settings* >
*Integrations* shows **Locked** until that token is typed in its *Admin token*
field and *Unlock* is pressed, then **Unlocked** with a *Lock* button; it is kept for that browser tab only. The
token is case-sensitive, and a wrong one says whether the server took it from
its start command, a file or its environment. After 10 different wrong tokens
from one computer in 15 minutes, the server refuses that computer's admin
token, even the right one, until the 15 minutes are up, and logs each wrong try.
Behind a reverse proxy every browser shares the proxy's address, so one person
guessing locks everyone out for that time. Everyone who can open
the app can sync (read) the allowed projects, and, once an admin allowed
writing, send changes to issues their plan synced; every send is in History
under the name they gave, which nothing checks unless the server takes names
from a sign-in proxy (*Sign-in through a proxy*). Anyone with the admin token, or
with the server's account on its machine (`<data>/secrets.json` holds the
tracker tokens), controls the integration. The server makes everything it
writes in the data folder readable only by its own account. Backups made before
tokens moved to `secrets.json` still hold them; delete those once newer ones exist.

## Building it from source

```sh
bun install                    # dev tools and the page's packages (web/ too)
bun run dev                    # page rebuilt on change, server from source on :8090 with .data-dev
bun run test                   # server unit tests, the page's golden and style tests
bun run typecheck              # tsc over server/, scripts/ and web/
bun run lint                   # ESLint over server/, scripts/, tests/api/ and web/
bun run build                  # the page, then the five binaries and SHA256SUMS, into dist/
bun scripts/build.ts linux-x64 # one binary only (linux-arm64, windows-x64, darwin-arm64, darwin-x64)
bun run test:api               # the API contract suite (bun test, tests/api/) against the server from source
PLANNER_SERVER_CMD=dist/relyk-chains-linux-x64 bun run test:api   # the same against a binary
bun run test:ui                # UI smoke test in jsdom (Node 18+); takes PLANNER_SERVER_CMD too
```

Building needs Bun 1.4 or later; cross-compiling downloads each target's Bun
runtime once. Node is needed only for the UI smoke test, never to run Relyk
Chains. The screenshot comparison is in [web/README.md](../web/README.md); the
guide for contributors is [AGENTS.md](../AGENTS.md).
