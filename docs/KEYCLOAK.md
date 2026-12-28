# Team server with Keycloak sign-in, step by step

The general options, sign-in rules and Docker notes are in [HOSTING.md](HOSTING.md).

This guide sets up one shared Relyk Chains server that people sign in to with
their Keycloak account. It is written for an air-gapped network: nothing is
downloaded on the server itself.

Want to see it working first? [deploy/keycloak-demo](../deploy/keycloak-demo/README.md)
runs the whole thing on a laptop in a few minutes.

Signing in with GitLab instead of Keycloak uses the same layout with oauth2-proxy's
GitLab provider: see [Signing in with GitLab](HOSTING.md#signing-in-with-gitlab).

## How it fits together

```text
browser --https--> oauth2-proxy (port 443) --http, this machine only--> relyk-chains (127.0.0.1:8080)
                         |
                         +--> Keycloak (sign-in)
```

- **Keycloak** knows who people are. You already have it.
- **oauth2-proxy** sends anyone not signed in to Keycloak, and passes signed-in
  people on to Chains with their email in the `X-Forwarded-Email` header.
- **relyk-chains** takes the person from that header (`--trust-user-header`). It
  has no logins of its own.

## What you need

Use Keycloak 26.4.4 or later: earlier versions can refuse the sign-in right after a sign-out with "Code not valid" ([keycloak#43853](https://github.com/keycloak/keycloak/issues/43853)); signing in again works.

- One Linux machine with systemd. 1 CPU and 1 GB of RAM are plenty for a team.
- A DNS name for it, such as `chains.corp`, and a certificate for that name from
  your internal CA (a `.crt` file with the chain, and its `.key`).
- Two binaries, copied in from a connected machine:
  - `relyk-chains-linux-x64` (or `-linux-arm64`) from a Relyk Chains release, or
    built with `bun run build`.
  - `oauth2-proxy` from
    [its releases](https://github.com/oauth2-proxy/oauth2-proxy/releases)
    (`oauth2-proxy-v7.15.6.linux-amd64.tar.gz`, or `linux-arm64`). Check it against
    the `sha256sum.txt` file next to it.
- Someone who can add a client in your Keycloak realm.

Below, the realm is `corp`, Keycloak is at `https://keycloak.corp`, and Chains
will be at `https://chains.corp`. Use your own names.

## 1. Set up the Keycloak client

In the Keycloak admin console, pick your realm, then:

1. **Clients > Create client.** Client type *OpenID Connect*, Client ID
   `chains`. Next.
2. Turn **Client authentication** on (this makes it a *confidential* client).
   Leave only *Standard flow* ticked. Next.
3. **Valid redirect URIs:** `https://chains.corp/oauth2/callback`.
   **Web origins:** `https://chains.corp`. Save.
4. **Credentials** tab: copy the **Client secret**. You'll need it in step 3.
5. **Client scopes** tab > `chains-dedicated` > **Add mapper > By configuration
   > Audience.** Name `audience-chains`, *Included Client Audience* `chains`,
   *Add to ID token* and *Add to access token* on. Save. oauth2-proxy refuses
   tokens that weren't made for this client, and this puts `chains` in them.

### Only let some people in (recommended)

Without this, everyone in the realm can sign in.

1. **Groups > Create group** `chains-users`, and add the people who should get
   in (or use a group you already have).
2. Back in `chains-dedicated` (step 5 above): **Add mapper > By configuration >
   Group Membership.** Name `groups`, *Token Claim Name* `groups`, **Full group
   path off**, the three *Add to …* switches on. Save.
3. oauth2-proxy gets `--allowed-group=chains-users` (already in the command
   below). Anyone else sees "403 Forbidden" after signing in.

### If your emails aren't verified

oauth2-proxy refuses anyone whose email Keycloak hasn't marked as verified, and
some people may have no email at all. Then sign people in by their Keycloak
username instead. In the oauth2-proxy command below, add:

```text
--oidc-email-claim=preferred_username
--prefer-email-to-user
--insecure-oidc-allow-unverified-email
```

and start Chains with `--trust-user-header X-Forwarded-User` instead of
`X-Forwarded-Email`. Each person is then known by their username (`jsmith`),
and `--admins` takes usernames too. Pick one way before people start using it:
switching later makes everyone a new person.

### Show people by their name from Keycloak (optional)

Without this, Chains shows each person by their email until someone types a
name in *People & teams*. With it, Chains takes the name Keycloak has for them
(first and last name, Keycloak's `name` claim), on their first sign-in and
again whenever it changes there. A name someone sets in *People & teams* always
wins; clear it there to go back to Keycloak's.

oauth2-proxy has no command-line flag for passing the name on, so this needs
its settings file (it calls the format "alpha config"). The file takes over the
Keycloak, Chains and header parts of the oauth2-proxy command; the rest stays
on the command line. Save it as `/etc/chains/oauth2-proxy.yaml`:

```yaml
server:
  bindAddress: ""
  secureBindAddress: 0.0.0.0:443
  tls:
    cert: { fromFile: /etc/chains/tls.crt }
    key: { fromFile: /run/credentials/oauth2-proxy.service/tls.key }
upstreamConfig:
  upstreams:
    - id: chains
      path: /
      uri: http://127.0.0.1:8080/
providers:
  - id: keycloak
    provider: keycloak-oidc
    clientID: chains
    clientSecretFile: /run/credentials/oauth2-proxy.service/client-secret
    scope: openid email profile
    code_challenge_method: S256
    allowedGroups: [chains-users]
    additionalClaims: [name]
    backendLogoutURL: https://keycloak.corp/realms/corp/protocol/openid-connect/logout?id_token_hint={id_token}
    oidcConfig:
      issuerURL: https://keycloak.corp/realms/corp
      emailClaim: email
      audienceClaims: [aud]
injectRequestHeaders:
  - name: X-Forwarded-Email
    values: [{ claimSource: { claim: email } }]
  - name: X-Forwarded-Name
    values: [{ claimSource: { claim: name } }]
```

In plain words: `additionalClaims: [name]` keeps the name from Keycloak's
sign-in token, and `injectRequestHeaders` hands Chains the email and the name
as two headers. oauth2-proxy deletes any copy of those headers a browser sends
before adding its own, so nobody can type in a name for themselves.

Then:

- Put the client secret alone in `/etc/chains/client-secret` (`chmod 600`),
  and take `OAUTH2_PROXY_CLIENT_SECRET` out of `oauth2-proxy.env`.
- In the oauth2-proxy unit (step 5), add
  `LoadCredential=client-secret:/etc/chains/client-secret` and replace the
  command with:

  ```ini
  ExecStart=/usr/local/bin/oauth2-proxy --alpha-config=/etc/chains/oauth2-proxy.yaml \
    --redirect-url=https://chains.corp/oauth2/callback --email-domain=* \
    --skip-provider-button --cookie-expire=12h \
    --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$$' --skip-auth-route='^/ext/'
  ```

- Start Chains with `--name-header X-Forwarded-Name` as well (or
  `PLANNER_NAME_HEADER=X-Forwarded-Name`).

The try-it kit in `deploy/keycloak-demo` runs exactly this, in
`oauth2-proxy.yaml`.

### Teams from Keycloak groups (optional)

When many people sign in but only some belong to a team, let Keycloak decide
who is on which team. Each sign-in then puts a person on the team their groups
say; people in no mapped group stay with no team and never show in a team's
Calendar, Capacity or Velocity.

1. In Keycloak, make a group per team, e.g. `/teams/data-platform`, and if you
   like a group whose members are that team's PMs, e.g.
   `/teams/data-platform/pms`. In the `chains` client's **groups** mapper, turn
   **Full group path** on, so the groups arrive as paths. `allowedGroups` in
   the oauth2-proxy file then needs the path too: `[/chains-users]`.
2. In the oauth2-proxy file above, add a third header:

   ```yaml
     - name: X-Forwarded-Groups
       values: [{ claimSource: { claim: groups } }]
   ```

   As with the other two, oauth2-proxy replaces any copy a browser sends.
3. Start Chains with `--groups-header X-Forwarded-Groups` as well (or
   `PLANNER_GROUPS_HEADER=X-Forwarded-Groups`). It needs
   `--trust-user-header`.
4. As an admin, open *Settings > People & teams > Manage*, then the *Teams*
   tab, and click a team's row. Under *People come from*, pick **From Keycloak group**;
   the fields *Keycloak group* and *PM group* (optional) then appear. Type the
   group's path in each. There is no Save: the choice and each field count at
   once, so type the group straight after the choice. From each person's next sign-in, they are on the team (as its PM
   if they are in the PM group), and someone who left the group leaves the
   team. A team left on **Managed in Chains** works as before: admins and its
   PM add people by hand, and groups never move anyone on it. A team that
   follows its group can't be changed by hand; change the group in Keycloak.
   If someone is in the groups of two teams, the first team made wins (a PM
   group before a plain one).

Group names can't contain a comma. Without `--groups-header`, every team is
managed in Chains, whatever was picked.

*People & teams* has a search, the filters *This team*, *No team* and *All*,
and pages, so it works with hundreds of people. An admin can also hide people
who haven't signed in for a number of days (they stay in History and come back
when they sign in), and, with groups on, list only people on a team or in a
mapped group. Everyone can still sign in and use plans either way.

The try-it kit has these groups: `ana` is in `/teams/data-platform`, `pm` also
in `/teams/data-platform/pms`, and `ben` in neither.

## 2. Install the binaries

```sh
sudo install -m 755 relyk-chains-linux-x64 /usr/local/bin/relyk-chains
sudo install -m 755 oauth2-proxy /usr/local/bin/oauth2-proxy
```

## 3. Keep the secrets in one root-only file

```sh
sudo mkdir -p /etc/chains
sudo install -m 600 /dev/null /etc/chains/oauth2-proxy.env
sudoedit /etc/chains/oauth2-proxy.env
```

Put two lines in it:

```sh
OAUTH2_PROXY_CLIENT_SECRET=the-client-secret-from-keycloak
OAUTH2_PROXY_COOKIE_SECRET=output-of-the-command-below
```

Make the cookie secret with `head -c 24 /dev/urandom | base64` (it must be 32
characters). Anyone with it can forge a sign-in, so don't paste it anywhere else.

Copy the certificate and key there too, readable only by root:

```sh
sudo install -m 644 chains.corp.crt /etc/chains/tls.crt
sudo install -m 600 chains.corp.key /etc/chains/tls.key
```

If your internal CA isn't trusted by the machine yet, add its root certificate
to the system store (on Debian/Ubuntu: copy it to
`/usr/local/share/ca-certificates/corp-ca.crt` and run
`sudo update-ca-certificates`). oauth2-proxy talks to Keycloak over https and
must trust it.

## 4. The two commands

These are what the systemd units below run. Shown on their own so you can try
them by hand first.

Chains:

```sh
relyk-chains \
  --host 127.0.0.1 --port 8080 \
  --data /var/lib/relyk-chains \
  --trust-user-header X-Forwarded-Email \
  --allowed-hosts chains.corp \
  --admins alice@corp.example,bob@corp.example \
  --sign-out-url /oauth2/sign_out
```

- `--host 127.0.0.1`: only programs on this machine can reach it. Never change
  this here: anyone who can reach Chains directly can claim to be anyone.
- `--allowed-hosts`: the name people type. Without it Chains refuses requests
  for `chains.corp`.
- `--admins`: the first admins, by the same id the header carries (their email,
  or username if you use the fallback above). They can create teams and set
  PMs. Listed people stay admins while they're on the list.
- `--sign-out-url`: adds **Sign out** to the menu under your name, going to
  oauth2-proxy's sign-out address. Leave it out and there's no Sign out.

oauth2-proxy (with the secrets from the file above in its environment):

```sh
oauth2-proxy \
  --provider=keycloak-oidc \
  --oidc-issuer-url=https://keycloak.corp/realms/corp \
  --client-id=chains \
  --scope="openid email profile" \
  --code-challenge-method=S256 \
  --redirect-url=https://chains.corp/oauth2/callback \
  --https-address=0.0.0.0:443 \
  --tls-cert-file=/etc/chains/tls.crt \
  --tls-key-file=/etc/chains/tls.key \
  --upstream=http://127.0.0.1:8080/ \
  --email-domain='*' \
  --allowed-group=chains-users \
  --skip-provider-button \
  --cookie-expire=12h \
  --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$' \
  --skip-auth-route='^/ext/' \
  --backend-logout-url="https://keycloak.corp/realms/corp/protocol/openid-connect/logout?id_token_hint={id_token}"
```

- `--oidc-issuer-url`: your realm's address, exactly as Keycloak reports it at
  `https://keycloak.corp/realms/corp/.well-known/openid-configuration` (the
  `issuer` line). A different spelling, even `http` for `https`, fails sign-in.
- `--scope`: keep it. Without it oauth2-proxy also asks for a `groups` scope
  that Keycloak doesn't have, and sign-in fails with `invalid_scope`.
- `--email-domain='*'`: anyone Keycloak lets in; the group does the limiting.
  Drop `--allowed-group` if you skipped the group.
- `--cookie-expire=12h`: people sign in again at least every 12 hours. Someone
  removed from the group keeps access until then.
- `--backend-logout-url`: when someone clicks **Sign out**, oauth2-proxy also
  ends their Keycloak session, by calling Keycloak's logout address with their
  sign-in token (it fills in `{id_token}` itself; type it exactly like that).
  Without it, Sign out only clears the proxy's cookie and Keycloak signs the
  person straight back in. Nothing to change in Keycloak for this.

### The calendar feed

*Calendar > Team > Subscribe* gives each person an address for their team's
time off as an internet calendar (`https://chains.corp/feed/<token>.ics`), for
Outlook's *Add calendar > Subscribe from web*. Outlook fetches it with no
browser and no sign-in cookie, so oauth2-proxy would send it to Keycloak. The
commands in this guide let that one path through:

```sh
  --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$'
```

Only a `GET` of exactly that shape skips the sign-in; every other address still
needs it. In a systemd unit the `$` is written `$$`. Chains checks the token
itself and answers 404 for one it doesn't know, one its owner replaced or
turned off, or while the Calendar module is off. The feed shows what its
owner's Calendar shows (their team), read only. Outlook on the desktop fetches
it from the person's own computer; Outlook on the web fetches it from
Microsoft's servers, so there it works only if those can reach `chains.corp`.
Leave the flag out and everything else works; the feed just doesn't load.

### Integrations

Following Jira, GitHub or GitLab, calendar sync and chat posts are off until
Chains is started with `--integrations` and an **admin token** of 16 characters
or more. Keycloak plays no part in it: people named in `--admins` need the token
too, to change *Settings > Integrations*. Put the token in a root-only file and
let systemd hand it over, in the Chains unit (step 5):

```sh
sudo sh -c 'umask 077; openssl rand -base64 24 > /etc/chains/integrations-token'
```

```ini
LoadCredential=integrations-token:/etc/chains/integrations-token
ExecStart=/usr/local/bin/relyk-chains … --integrations --integrations-admin-token-file %d/integrations-token
```

What each integration calls and stores is in
[HOSTING.md](HOSTING.md#integrations). GitLab's optional webhook calls
`/api/integrations/gitlab/hook` with its own secret and no sign-in, so
oauth2-proxy has to let that one path through:
`--skip-auth-route='POST=^/api/integrations/gitlab/hook'`, with a `$` at the end
of the pattern (`$$` in a systemd unit).

### AI access

With *Access tokens* turned on (see [HOSTING.md](HOSTING.md#ai-access)), an
AI app or a script signs in with a token instead of Keycloak: it can't follow
a browser sign-in. The commands in this guide let `/ext/` through to Chains,
which checks the token itself:

```sh
  --skip-auth-route='^/ext/'
```

It has no `$`, so it is written the same in a systemd unit. Every other address
still needs the Keycloak sign-in. A request to `/ext/` without a valid token
gets 401 from Chains, not a redirect to Keycloak. oauth2-proxy passes the
`Authorization` header through on this route, and Chains ignores
`X-Forwarded-Email` and the other proxy headers on `/ext/`, so a forged one
signs nobody in. While *Access tokens* is off, `/ext/` answers 404. Leave the
flag out and nothing else changes; AI apps and scripts just can't connect.

## 5. Run them with systemd

`/etc/systemd/system/relyk-chains.service`:

```ini
[Unit]
Description=Relyk Chains
After=network.target

[Service]
ExecStart=/usr/local/bin/relyk-chains --host 127.0.0.1 --port 8080 --data /var/lib/relyk-chains \
  --trust-user-header X-Forwarded-Email --allowed-hosts chains.corp \
  --admins alice@corp.example,bob@corp.example --sign-out-url /oauth2/sign_out
DynamicUser=yes
StateDirectory=relyk-chains
UMask=0077
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/oauth2-proxy.service`:

```ini
[Unit]
Description=oauth2-proxy for Relyk Chains
After=network-online.target relyk-chains.service
Wants=network-online.target

[Service]
# The client and cookie secrets, root-only; never on the command line, where everyone sees them.
EnvironmentFile=/etc/chains/oauth2-proxy.env
# The key is handed over by systemd, so the service account never needs to read /etc/chains.
LoadCredential=tls.key:/etc/chains/tls.key
ExecStart=/usr/local/bin/oauth2-proxy --provider=keycloak-oidc \
  --oidc-issuer-url=https://keycloak.corp/realms/corp --client-id=chains \
  --scope="openid email profile" --code-challenge-method=S256 \
  --redirect-url=https://chains.corp/oauth2/callback \
  --https-address=0.0.0.0:443 --tls-cert-file=/etc/chains/tls.crt --tls-key-file=%d/tls.key \
  --upstream=http://127.0.0.1:8080/ --email-domain=* --allowed-group=chains-users \
  --skip-provider-button --cookie-expire=12h \
  --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$$' --skip-auth-route='^/ext/' \
  --backend-logout-url="https://keycloak.corp/realms/corp/protocol/openid-connect/logout?id_token_hint={id_token}"
DynamicUser=yes
AmbientCapabilities=CAP_NET_BIND_SERVICE
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now relyk-chains oauth2-proxy
systemctl status relyk-chains oauth2-proxy
```

Both start at boot and restart if they stop. Logs:
`journalctl -u relyk-chains -u oauth2-proxy`. Open the firewall for port 443
only; nothing else needs to be reachable.

## 6. First sign-in

1. Open `https://chains.corp` as one of the `--admins`. Keycloak asks you to
   sign in, then Chains opens. Your email shows at the foot of the sidebar.
2. *Settings > People & teams*: create the team (or teams).
3. Ask everyone to sign in once: people appear in the list the first time they
   sign in, with no team yet.
4. Add each person to a team and make one of them **PM**. From then on PMs add
   their own people, set names, and keep the team's calendar (OOO and holidays).
   See [People and teams](HOSTING.md#people-and-teams) for who can do what.

You can then take people off `--admins` if you like; give someone the admin
role in *People & teams* first, so the server always has one.

## 7. Backups

Everything lives in `/var/lib/relyk-chains` (with `DynamicUser=yes` systemd
keeps it in `/var/lib/private/relyk-chains`, linked from there).

- Chains copies `planner.db` into `backups/` there every day and keeps 14.
- Back that folder up with whatever you use for other servers. For a copy you
  can open anywhere: *Settings > Plans and storage > Back up every plan*. Signed
  in as an admin, that file also holds people, teams, OOO, holidays and sprints.
- To restore: stop Chains, put `planner.db` back, start it. If you use
  integrations, put `secrets.json` from the same folder back too: it holds the
  tracker tokens, the webhook address and people's calendar addresses, and is
  not in `planner.db` or `backups/`. Without it an admin types the tokens again
  and people paste their calendar addresses again. Keep copies of it as safe as
  a password.

The secrets in `/etc/chains` aren't in those backups; keep a copy of that folder
somewhere safe as well.

## 8. Upgrades

For either program: copy the new binary over the old one, then restart it.

```sh
sudo install -m 755 relyk-chains-linux-x64 /usr/local/bin/relyk-chains
sudo systemctl restart relyk-chains
```

The restart takes a few seconds; people's pages reconnect on their own. Take a
*Back up every plan* before upgrading Chains, and read oauth2-proxy's release
notes before a new major version. Sign-ins survive a restart of either: they
live in the browser's cookie.

## Security model

- **Chains believes whatever the header says.** That's safe only because
  nothing but oauth2-proxy can reach it: it listens on 127.0.0.1, so other
  machines can't connect at all.
- **oauth2-proxy replaces the header.** If a browser sends its own
  `X-Forwarded-Email` (or `X-Forwarded-User`), oauth2-proxy drops it and sets the
  signed-in person's. A request without a valid sign-in cookie never reaches
  Chains.
- **Anyone with a shell on the server** can reach 127.0.0.1:8080 and claim to be
  anyone. Keep shell access to the people who run it.
- **Keycloak decides who gets in.** Disable someone there (or take them out of
  `chains-users`) and they can't sign in again; an open session lasts until
  `--cookie-expire`.
- **Names from Keycloak** (`--name-header`) are trusted the same way: only
  oauth2-proxy can set that header. A header that arrives twice is ignored.
- **The calendar feed** (`/feed/…`, see step 4) and **AI access** (`/ext/…`)
  are the paths oauth2-proxy lets through without a sign-in. Under `/ext/`
  Chains signs a request in by its access token alone, or refuses it (401).
- The calendar feed carries only time off and holidays, and
  only for whoever holds its secret address; *Regenerate* or *Turn off* in
  *Subscribe* stops the old one at once. Chains keeps only a hash of each
  address and leaves it out of its log; oauth2-proxy's own request log
  (`--request-logging=false` turns it off) still shows it.
- **Sign out ends both sessions**, the proxy's and Keycloak's, so the next
  person at a shared computer has to type a password.
- Chains keeps History of who changed what, and never sees passwords.

## Optional: the same layout with Docker

If your servers run containers, keep the same shape: Chains on a private Docker
network with no published port, oauth2-proxy the only thing published.

```sh
docker network create chains
docker volume create chains-data

docker run -d --name relyk-chains --restart unless-stopped --network chains \
  -v chains-data:/data \
  -e PLANNER_USER_HEADER=X-Forwarded-Email \
  -e PLANNER_ALLOWED_HOSTS=chains.corp \
  -e PLANNER_ADMINS=alice@corp.example,bob@corp.example \
  -e PLANNER_SIGN_OUT_URL=/oauth2/sign_out \
  relyk-chains:1.0.0

docker run -d --name oauth2-proxy --restart unless-stopped --network chains \
  -p 443:443 --env-file /etc/chains/oauth2-proxy.env \
  -v /etc/chains:/etc/chains:ro \
  quay.io/oauth2-proxy/oauth2-proxy:v7.15.6 \
  --provider=keycloak-oidc --oidc-issuer-url=https://keycloak.corp/realms/corp \
  --client-id=chains --scope="openid email profile" --code-challenge-method=S256 \
  --redirect-url=https://chains.corp/oauth2/callback \
  --https-address=0.0.0.0:443 --tls-cert-file=/etc/chains/tls.crt --tls-key-file=/etc/chains/tls.key \
  --upstream=http://relyk-chains:8080/ --email-domain='*' --allowed-group=chains-users \
  --skip-provider-button --cookie-expire=12h \
  --skip-auth-route='GET=^/feed/[A-Za-z0-9_-]{32}[.]ics$' --skip-auth-route='^/ext/' \
  --backend-logout-url="https://keycloak.corp/realms/corp/protocol/openid-connect/logout?id_token_hint={id_token}"
```

- Never add `-p 8080:8080` to the Chains container: that would let people skip
  the sign-in. Inside the `chains` network, only oauth2-proxy can reach it.
- The oauth2-proxy container runs as a non-root user, so the key file must be
  readable by it (`chmod 644`, or copy it into a folder only Docker can read).
- Air-gapped: `docker save` both images on a connected machine and
  `docker load` them on the server (see [Run it in Docker](HOSTING.md#run-it-in-docker)).
- Backups: `docker cp relyk-chains:/data/planner.db ./chains-backup.db`, or back
  up the `chains-data` volume.

