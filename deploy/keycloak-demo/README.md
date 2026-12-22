# Try it: Relyk Chains with Keycloak sign-in, on your laptop

This runs the same setup as [docs/KEYCLOAK.md](../../docs/KEYCLOAK.md) on one
machine, so you can see sign-in, *People & teams* and the Calendar working
before setting up the real thing. Everything stays on `localhost` over plain
http. Demo passwords and secrets only: never use it for real data.

What runs:

| What | Where | How |
|---|---|---|
| Keycloak 26.4, dev mode, built-in database, realm `chains` | http://localhost:8180 | Docker container `chains-keycloak-demo` |
| oauth2-proxy v7.15.6 | http://localhost:4180 (open this one) | plain program |
| Relyk Chains | 127.0.0.1:8091, reachable only through the proxy | plain program |

## You need

- Docker (Docker Desktop, colima or plain Docker on Linux), with about 1 GB of
  RAM free for Keycloak.
- `curl` and `bash`. macOS or Linux, Intel or ARM.
- Relyk Chains: a binary from a release (`--chains path/to/relyk-chains-…`), or
  [Bun](https://bun.sh) and this checkout.
- oauth2-proxy: `start.sh` downloads it from GitHub the first time. Offline? Get
  `oauth2-proxy-v7.15.6.<linux|darwin>-<amd64|arm64>.tar.gz` from
  [its releases](https://github.com/oauth2-proxy/oauth2-proxy/releases)
  elsewhere and pass `--oauth2-proxy path/to/oauth2-proxy`. The Keycloak image
  (`quay.io/keycloak/keycloak:26.4.7`) must be pullable or already loaded.

## Start

```sh
deploy/keycloak-demo/start.sh
# or: deploy/keycloak-demo/start.sh --chains ./relyk-chains-darwin-arm64 --oauth2-proxy ~/Downloads/oauth2-proxy
```

The first start takes a minute or two (Keycloak's image is about 500 MB). It
prints `Ready` when everything answers.

To let others try it from their own machines, give the name they reach this
one by, such as its Tailscale name or a LAN name:

```sh
deploy/keycloak-demo/start.sh --host mac.example.ts.net
```

Then everyone opens `http://<that name>:4180` instead of localhost, ports 4180
and 8180 must be open to them, and Chains still listens only on this machine.
Changing the name restarts Keycloak from scratch (the realm is set up again).

If a port is already taken, `start.sh` says so; pick others with
`PROXY_PORT=4280 KC_PORT=8280 CHAINS_PORT=8095 deploy/keycloak-demo/start.sh`
(browsers refuse some ports, such as 4190, so stick to ones like these).
The sign-in page is then on `PROXY_PORT` instead of 4180.

## Sign in and try it

Open http://localhost:4180. It sends you to Keycloak; sign in as one of these:

| User | Name | Password | In Chains |
|---|---|---|---|
| `admin` | Alice Okafor | `admin-pass` | admin (from `--admins admin@chains.test`) |
| `pm` | Pat Nguyen | `pm-pass` | in `/teams/data-platform/pms`: PM once a team follows that group |
| `ana` | Ana López | `ana-pass` | in `/teams/data-platform` |
| `ben` | Ben Carter | `ben-pass` | in no team group |
| `outsider` | Olly Smith | `outsider-pass` | not in the `chains-users` group: gets "403 Forbidden" |

To switch user, click your name at the foot of the sidebar, then **Sign out**.
That ends the Keycloak session too, so you're back on Keycloak's sign-in page.

Things to try:

1. Sign in once as `pm`, `ana` and `ben`, so Chains knows them.
2. As `admin`: *Settings > People & teams*, create a team, add `pm@chains.test`
   to it and make them **PM**.
3. As `pm`: add `ana` and `ben` to the team, then open the Calendar, click
   *Add OOO* and mark `ana` out for a few days.
4. As `ana`: the sidebar shows the team, and the Calendar shows the OOO.
5. Teams from groups: as `admin`, give the team the group `/teams/data-platform`
   and PM group `/teams/data-platform/pms`, and pick **From Keycloak group**.
   At their next sign-in `ana` is on it and `pm` is its PM; `ben` has no team.
6. As `outsider`: Keycloak accepts the password, then the proxy refuses with
   "403 Forbidden".

Each person shows by their Keycloak name (Ana López) at the foot of the
sidebar, in History and in *People & teams*. Change a name in Keycloak's admin
console and Chains picks it up at that person's next sign-in, unless someone
set a name for them in *People & teams*, which always wins.

oauth2-proxy's settings are in `oauth2-proxy.yaml`: a settings file is the only
way to pass Keycloak's name on to Chains (see KEYCLOAK.md, *Show people by
their name from Keycloak*).

Keycloak's admin console is at http://localhost:8180 (`admin` / `admin`), if you
want to see how the `chains` client is set up. It matches KEYCLOAK.md step 1.

## AI access

The proxy lets `/ext/` through to Chains, which signs those requests in by an
access token (see HOSTING.md, *AI access*). To try it:

1. As `admin`: *Settings > Modules*, turn on **Access tokens**.
2. As anyone: *Settings > Access tokens*, *New token*, copy it.
3. Check it: `curl -H "Authorization: Bearer <token>" http://localhost:4180/ext/api/me`
   answers as that person; without the header it's 401 from Chains, while
   http://localhost:4180/api/me still sends you to Keycloak.
4. Connect an AI app to `http://localhost:4180/ext/mcp` with that token. For
   Open WebUI in Docker on this machine (HOSTING.md, *Everything on one
   machine*), the URL is `http://host.docker.internal:4180/ext/mcp`; the kit's
   Chains already answers to that name.

## Stop and clean up

```sh
deploy/keycloak-demo/stop.sh           # stop; keeps the data for next time
deploy/keycloak-demo/stop.sh --clean   # also delete the container, the data and the oauth2-proxy download
docker rmi quay.io/keycloak/keycloak:26.4.7   # if you want the disk space back
```

Logs, data and PID files are in `$TMPDIR/chains-keycloak-demo` (or
`/tmp/chains-keycloak-demo`).

## Something went wrong?

- **`start.sh` says Keycloak didn't come up:** `docker logs chains-keycloak-demo`.
  Port 8180, 4180 or 8091 in use? Stop what's using it.
- **"403 Forbidden" for a user in the group:** see
  `$TMPDIR/chains-keycloak-demo/logs/oauth2-proxy.log`.
- **Changed `realm.json` or `start.sh`?** `start.sh` notices and starts again
  with a fresh Keycloak (the realm is imported only when the container is
  created).
