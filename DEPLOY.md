# Deploying to the server

The production server is a small Ubuntu 26.04 VM (1 CPU, 1 GB RAM) with a fixed public IP. It runs
its images from GitHub Container Registry with Docker Compose, and every merge to `main` is deployed
to it automatically.

## How it works

```
merge to main ─► CI ─► publish images ─► deploy job ──ssh──► transit-deploy <sha>      (as deploy)
                       ghcr.io/…:sha-<commit>               │ git checkout <sha>
                                                             │ that commit's deploy/deploy.sh:
                                                             │   sync transit.service
                                                             │   stack.sh: bws run → compose pull, rollout, up
                                                             ▼ writes /opt/transit/.env
                                              transit-update.path ─► bootstrap.sh update  (as root,
                                              transit-update.timer (daily) ─┘     from main, not from CI)
```

**Nothing is run by hand after the first setup.** Every merge to `main` updates everything on the
server by itself, in two parts:

- **As `deploy`, on every deploy:** `/usr/local/bin/transit-deploy` is a small, stable launcher. It
  picks and checks out the commit, then runs _that commit's_ `deploy/deploy.sh`. So changes to the
  deploy logic, `compose.yaml` and the `transit.service` boot unit take effect with the deploy that
  brings them.
- **As root, after every deploy and daily:** `transit-update` runs `deploy/bootstrap.sh update` from
  a root-owned clone of `main` (`/usr/local/lib/transit/repo`). Root never runs code from the
  deploy-writable checkout. This applies packages, Docker, AppArmor, ufw, the launcher itself and the
  SSH hardening. It never touches keys, passwords or the Bitwarden token. SSH changes are validated with
  `sshd -t` first, and the previous config is kept if they fail, so an update can't lock you out.
  - It is triggered when a deploy rewrites `/opt/transit/.env`, but it always fetches `main` itself, so
    GitHub Actions can't choose what runs as root. CI has no root access at all.

- **Push-based deploy over SSH.** After CD has pushed `sha-<commit>` images, the `deploy` job in
  `.github/workflows/cd.yml` connects as `deploy@<server>` with a dedicated CI key. On the server that
  key is locked to one command (`restrict,command="/usr/local/bin/transit-deploy"` in
  `authorized_keys`), so it cannot open a shell, forward ports or run anything else. The script accepts
  only a full commit sha that is on `main`, then pulls those images and updates the stack without
  downtime (next point). If a new container doesn't pass its health check, the job fails and the
  old version keeps running.
- **Only what changed is deployed.** CD builds a server's image only if something in it changed since
  its last published image: `servers/<name>/`, or what every server shares (`packages/`, the root
  `package.json`, `bun.lock`, `bunfig.toml`, `.dockerignore`), which rebuilds all of them
  (`deploy/needs-build.sh`). An unchanged image just gets the new commit's `sha-…` tag, and `deploy.sh`
  leaves its container running. A change to a service's settings (`compose.yaml` or Bitwarden) still
  replaces its container. To build and deploy every server, use **Actions → CD → Run workflow**.
- **Updates without downtime.** `deploy/rollout.sh` replaces the services one at a time
  (`curlbus-relay`, `mcp-server`, `website`, then `cloudflared` if its image changed): it starts a second
  container with the new image next to the old one (`compose up --no-recreate --scale <service>=2`),
  waits until Docker reports it `healthy`, and only then stops the old one with SIGTERM, which lets
  requests in flight finish. While both run, the service name (`mcp-server:3000`, what cloudflared
  calls) resolves to both, so a request always reaches a container that is up. A new container that is
  not healthy within 180 s is removed and the old one keeps serving. A plain `compose up` stops the
  old container first: the server was unreachable until the new one was healthy. At most one extra
  container runs at a time (tens of MB), which the 1 GB server has room for. Services with a fixed
  host port can't run twice, so `mcp-server` publishes none: the SSH tunnel's `127.0.0.1:3000` is a
  small `loopback` service (socat) that forwards to `mcp-server:3000` and is not touched by deploys.
  - Why this option: it deploys seconds after the images exist, a failed deploy shows up red in the
    Actions tab, and it adds no new software on the server. A pull-based updater (Watchtower or a
    polling timer) would need nothing from GitHub, but it deploys late, fails silently, and adds one
    more component to keep updated.
- **No registry token.** The repository and all GHCR packages are public, so the server pulls
  anonymously. If the packages are ever made private, run `docker login ghcr.io` as `deploy` with a
  fine-grained token that only has `read:packages`.
- **Every variable in Bitwarden.** Everything you set for the stack, secret or not, lives in one place:
  **Bitwarden Secrets Manager** (step 4). Nothing is in git, GitHub or an env file on the server.
  `deploy/stack.sh` starts the stack with `bws run`, which hands the variables to compose, and
  `deploy/compose.yaml` passes each service only the ones it lists. The only credential on the server is a
  read-only access token in `/opt/transit/bws.token`: mode 600, readable only by `deploy`. Without it
  nothing starts. The `bws` CLI is installed by `bootstrap.sh` at a pinned version, checked against a
  pinned sha256, and kept in place by `transit-update`. (The three `DEPLOY_*` secrets in step 6 are
  GitHub's own way in, not variables of the stack, so they stay in GitHub.)
- **Nothing listens publicly except SSH.** ufw allows only OpenSSH, rate-limited (`ufw limit`). The MCP endpoint is published on
  `127.0.0.1:3000` only (for an SSH tunnel, through the `loopback` service). The public URL is a **Cloudflare Tunnel**: `cloudflared`
  connects _out_ to Cloudflare, so no inbound port is opened and the server's IP is not exposed, and
  **Cloudflare Access** lets through only requests that carry your service token. The relay has no
  published port, and it sits on its own compose network (`relay`) shared only with `mcp-server`, so
  neither `cloudflared` nor `loopback` can reach it. `/mcp` also refuses unknown `Host` names and any
  browser `Origin` (DNS-rebinding protection; `ALLOWED_HOSTS` / `ALLOWED_ORIGINS`), bodies over 64 KiB
  (413), and more than 32 requests at once (503).
- **Nothing runs as root.** Docker is installed **rootless**: the daemon runs as the unprivileged
  `deploy` user (a systemd user service), the root daemon is disabled and masked, and nobody is in the
  `docker` group. Every service also sets `user: "65532:65532"` (distroless `nonroot`) in compose, with a
  read-only filesystem (plus a small `noexec` tmpfs on `/tmp`), all capabilities dropped,
  `no-new-privileges`, and memory and process-count limits. A container escape, or a
  leaked CI key, therefore lands as an unprivileged user rather than root.
- **Starts on boot.** `deploy` has lingering enabled, so its rootless Docker daemon starts at boot and
  restarts the containers (`restart: unless-stopped`). The `transit.service` user unit runs
  `docker compose up` at boot as well.
- **SSH.** Keys only, only the `deploy` user, no root login, no forwarding except the local one the
  tunnel needs, and only post-quantum hybrid key exchange
  (`mlkem768x25519-sha256`, `sntrup761x25519-sha512`), so recorded traffic can't be decrypted later by
  a quantum computer. Your SSH client must be **OpenSSH 9.0 or newer** (see step 3). The GitHub runner's
  OpenSSH supports `sntrup761x25519-sha512`.
- **The rest.** Unattended security upgrades are on, Docker logs are rotated, and kernel settings that
  hide kernel pointers and logs, block unprivileged eBPF and ignore ICMP redirects are in
  `/etc/sysctl.d/90-transit-hardening.conf`. 2 GB of swap is added
  because the server has 1 GB of RAM.

| Path on the server               | What                                                         |
| -------------------------------- | ------------------------------------------------------------ |
| `/opt/transit/repo`              | Clone of this repo, checked out at the deployed commit       |
| `/opt/transit/bws.token`         | Bitwarden machine-account access token (step 4, mode 600)    |
| `/opt/transit/.env`              | Image tags of the running deploy, written by each deploy     |
| `/usr/local/bin/bws`             | Bitwarden Secrets Manager CLI, pinned by `bootstrap.sh`      |
| `/usr/local/bin/transit-deploy`  | Deploy launcher (root-owned copy of `deploy/transit-deploy`) |
| `/usr/local/lib/transit/repo`    | Root's own clone of `main`, used by `transit-update`         |
| `/usr/local/sbin/transit-update` | Root-level update: `bootstrap.sh update` from `main`         |

## Setup, once

Commands marked **laptop** run on your own computer. On Windows they work the same in PowerShell.
Commands marked **server** run in the root shell you already have on the server.

### 1. Create your SSH key (laptop)

Skip this step if you already have `~/.ssh/id_ed25519.pub`.

```sh
ssh-keygen -t ed25519 -C "omri-laptop"     # Enter, then choose a passphrase
cat ~/.ssh/id_ed25519.pub                   # copy this single line
```

### 2. Run the bootstrap (server, as root)

```sh
curl -fsSLO https://raw.githubusercontent.com/OmriBarZik/transportation-MCP/main/deploy/bootstrap.sh
less bootstrap.sh                           # read what it does
bash bootstrap.sh setup "ssh-ed25519 AAAA... omri-laptop"   # the line from step 1, in quotes
```

The script:

- updates the system;
- installs Docker Engine and the compose plugin from Docker's official apt repository, then disables
  the root daemon;
- creates the `deploy` user, in the `sudo` group only. It asks you to choose a password, which is used
  only for `sudo`;
- authorizes your key for `deploy`;
- clones the repo to `/opt/transit/repo`;
- sets up rootless Docker for `deploy` (`dockerd-rootless-setuptool.sh`, lingering, and an AppArmor
  profile for `rootlesskit`, which Ubuntu requires);
- enables ufw (SSH only, rate-limited), unattended upgrades and the kernel hardening settings;
- installs the deploy launcher and the automatic root-level updates (`transit-update.timer` and
  `transit-update.path`), and the host status report to Grafana every 15 minutes (`transit-host-status.timer`,
  see [Updates and reboots](#updates-and-reboots));
- runs a first deploy of the current `main` only if `/opt/transit/bws.token` already exists. On a new
  server it doesn't yet: the first deploy is the `transit-deploy` at the end of step 4.

If it stops at "Setting up rootless Docker", it prints the AppArmor and sysctl state it found; fix
what it names and run the same command again. It is safe to run again. After this first run, you never
need to run it again: `transit-update` keeps the server's setup in step with `main`.

**Already set up before automatic updates existed?** Run the latest `setup` once more, as root. This is
the last manual run:

```sh
curl -fsSLO https://raw.githubusercontent.com/OmriBarZik/transportation-MCP/main/deploy/bootstrap.sh
bash bootstrap.sh setup
```

### 3. Check the key login, then turn off passwords and root login

**Laptop**, in a new terminal, while the root session stays open:

```sh
ssh -V                                      # must say OpenSSH_9.0 or newer
ssh -v deploy@<server-ip> 2>&1 | grep 'kex: algorithm'   # then Ctrl-D
ssh deploy@<server-ip>
sudo -v                                     # the password you chose in step 2
```

The `kex: algorithm` line should show `mlkem768x25519-sha256` or `sntrup761x25519-sha512`. If your
client is older (some Windows builds ship an old OpenSSH), update it before the next step: after
hardening, the server refuses older clients.

If both commands work, go back to the **server** root shell:

```sh
bash bootstrap.sh harden-ssh
```

`harden-ssh` refuses to run if `deploy` has no key or no password. It turns off passwords and root
login, lets only `deploy` log in, turns off agent, X11 and remote forwarding, allows only the post-quantum key exchanges this server's OpenSSH offers, asks for confirmation,
validates the config with `sshd -t`, and only then reloads SSH. Run `ssh deploy@<server-ip>` once more from a new
terminal before you close the root session. From now on, log in as `deploy` and use `sudo`.

### 4. Variables in Bitwarden Secrets Manager (required)

Every variable of the stack, secret or not, lives **only** in one Bitwarden project, and nothing starts
without it. The server keeps only an access token that can **read** that project. In the
[Bitwarden web app](https://vault.bitwarden.com) (or `vault.bitwarden.eu` if your account is in the EU
cloud):

1. **Create a free organization.** _New organization_, plan **Free**, and tick **Secrets Manager**
   (Secrets Manager's free plan: 2 users, 3 projects, 3 machine accounts, no card). If you already
   have an organization, turn on Secrets Manager in its _Billing → Subscription_ instead.
2. **Create the project.** Switch to **Secrets Manager** (product switcher, top right) → _New →
   Project_, name it `transit`.
3. **Add the variables**, in project `transit`: _New → Secret_. The **name** is the variable name, so type
   it exactly. All are optional; leave out the ones you don't need, and the default applies:

   | Name                                                       | Value                                                                                                         |
   | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
   | `MOT_SIRI_API_KEY`                                         | Your MoT SIRI key (without it, curlbus is used)                                                               |
   | `CLOUDFLARE_TUNNEL_TOKEN`                                  | The tunnel token from step 7 (add it then; without it there is no public URL)                                 |
   | `PUBLIC_MCP_URL`                                           | The MCP server's public address, shown on the website (step 8). Default: `https://transit.omribarzik.com/mcp` |
   | `ALLOWED_HOSTS`                                            | Hostnames `/mcp` answers to. Needed for a public URL (step 7). Default: `localhost,127.0.0.1`                 |
   | `REDIRECT_FROM_HOSTS`, `REDIRECT_TO`                       | Only after a move to a new domain, see "Moving to a new domain" below                                         |
   | `MOT_ALERTS_URL`, `MOT_ALERTS_API_KEY`                     | See "Service alerts" below                                                                                    |
   | `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`                   | See "Backups" below                                                                                           |
   | `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`   | See "Backups" below                                                                                           |
   | `GRAFANA_OTLP_URL`, `GRAFANA_INSTANCE_ID`, `GRAFANA_TOKEN` | See "Metrics" below                                                                                           |
   | `LOG_LEVEL`, `TRANSIT_REALTIME_PROVIDER`, …                | Any other variable in the README's [Configuration](README.md#configuration-environment-variables-only)        |

   `HOST`, `PORT`, `RELAY_HOST`, `RELAY_PORT`, `CURLBUS_RELAY_URL` and `LOG_FORMAT` are fixed by the images
   and `compose.yaml`. Don't create two secrets with the same name: `bws run` then refuses to start.

4. **Create a read-only machine account.** _New → Machine account_, name it `transit-server`. In its
   _Projects_ tab add `transit` with permission **Can read** (not _Can read, write_). Give it no other
   project: the stack gets everything this account can read.
5. **Create the access token.** In the machine account's _Access tokens_ tab: _Create access token_,
   name `kamatera`, expiry _Never_ (or a date, and repeat these steps before it). Copy the token now:
   it is shown only once. It is a password for these variables: don't paste it into chat, email, a git
   repository or GitHub.
6. **Put it on the server** (as `deploy`). `cat` reads what you paste, so the token stays out of your
   shell history:

   ```sh
   (umask 077; cat > /opt/transit/bws.token)   # paste the token, Enter, then Ctrl-D
   chmod 600 /opt/transit/bws.token
   ls -l /opt/transit/bws.token                # -rw------- 1 deploy deploy
   bws config server-base https://vault.bitwarden.eu   # ONLY if your account is in the EU cloud
   ```

7. **Check it works:**

   ```sh
   export BWS_ACCESS_TOKEN="$(cat /opt/transit/bws.token)"
   bws project list --output table                  # shows transit, and nothing else
   bws secret list --output json | grep '"key"'     # names only; without grep it prints the values
   unset BWS_ACCESS_TOKEN
   transit-deploy                                   # the first deploy on a new server; every service healthy
   docker compose -p transit ps
   docker compose -p transit logs --tail=50 mcp-server   # SIRI in use, if you added the key
   ```

   With the tunnel token in Bitwarden, the tunnel also shows _Healthy_ in the Cloudflare dashboard.

**Moving from `transit.env`.** Servers set up earlier kept the settings that aren't secret in
`/opt/transit/transit.env`. Before you merge the change that removed it, add each setting that has a value
there to Bitwarden, with the same value (not `BWS_PROJECT_ID`, which is no longer used). If your account is
in the EU cloud, run the `bws config server-base` line above and delete `BWS_SERVER_URL` from the file. A
deploy stops and names any setting that is missing or different, while the running version keeps serving.
When a deploy says the file is no longer used, delete it: `rm /opt/transit/transit.env`. Rolling back to a
commit from before this change needs the file again, with `BWS_PROJECT_ID`.

From then on, every deploy and every boot (`transit.service`) reads the variables from Bitwarden. If
Bitwarden can't be reached or the token is refused, the deploy fails and nothing is restarted, so the
running containers keep the values they had. At boot, the containers start with the values they had,
and `transit.service` retries every 30 s. To change a variable, edit it in Bitwarden and run
`transit-deploy`.

- **Revoke the server's access:** delete the access token in the machine account's _Access tokens_ tab.
- **Rotate the token:** create a new one, overwrite `/opt/transit/bws.token` as above, run
  `transit-deploy`, then delete the old token in Bitwarden.
- Docker keeps each container's environment, so `docker inspect` as `deploy` still shows the values
  the running containers have, secrets included.

### 5. Create the CI deploy key (laptop)

This key is separate from yours, so it can be revoked on its own and is never used interactively.

```sh
ssh-keygen -t ed25519 -f transit-deploy -N "" -C "github-actions"
cat transit-deploy.pub                      # public half, for the server
cat transit-deploy                          # private half, for GitHub (step 6)
```

**Server:**

```sh
sudo bash bootstrap.sh add-ci-key "ssh-ed25519 AAAA... github-actions"
```

The script prints the exact `DEPLOY_KNOWN_HOSTS` line, which is the server's pinned host key, so CI never
trusts an unknown host. Once the private key is stored in GitHub, delete both `transit-deploy` files
from your laptop.

### 6. GitHub settings

In the repository: **Settings → Environments → New environment → `production`**.

- Optional: under _Deployment branches and tags_, choose _Selected branches_ and add `main`.
- Add three **environment secrets**:

| Name                 | Value                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `DEPLOY_HOST`        | `<server-ip>`, the address you SSH to                                                      |
| `DEPLOY_SSH_KEY`     | Full contents of the private `transit-deploy` file, including the `-----BEGIN`/`END` lines |
| `DEPLOY_KNOWN_HOSTS` | The line `add-ci-key` printed: `<server-ip> ssh-ed25519 AAAA...`                           |

`DEPLOY_HOST` is a secret, not a variable, so the server's address stays private: GitHub masks it in the
logs, and the workflow never prints it. Until all three are set, the deploy step says so in a notice and
succeeds, so CD stays green.

No other secret is needed. Publishing to GHCR uses the built-in `GITHUB_TOKEN`, and pulls are anonymous.

To check everything end to end, go to **Actions → CD → Run workflow** on `main`, or merge any PR. The
`Deploy to production` job should finish with every service `healthy`.

### 7. Public URL with Cloudflare (optional)

Gives the MCP a URL like `https://transit.<your-domain>/mcp`, protected by Cloudflare Access. The domain
must be on Cloudflare. All of this is in the [Cloudflare dashboard](https://one.dash.cloudflare.com):

1. **Create the tunnel.** _Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared_, name it
   `transit`. On the install page, choose _Docker_ and copy only the token (the long string after
   `--token`). Don't run the command shown: compose runs cloudflared.
2. **Route the hostname.** In the tunnel's _Public Hostname_ tab, add hostname `transit` on your domain,
   service type `HTTP`, URL `mcp-server:3000`. This creates the DNS record for you. This must be the
   tunnel's **only** route:
   - no `SSH` or `TCP` service, and no route to `localhost`, the host or the server's IP;
   - no other public hostnames, except the website's (step 8);
   - keep the default catch-all, `http_status:404`, which answers every other request.

   The public URL then reaches only the MCP HTTP endpoint. SSH is never exposed through Cloudflare: you
   reach it only at the server's IP (`ssh deploy@<server-ip>`), and the tunnel's DNS record is a
   Cloudflare CNAME, so the URL doesn't reveal that IP. Don't add a DNS record for the server's IP
   either.

3. **Create a service token.** _Zero Trust → Access → Service auth → Service Tokens → Create_, name it
   `claude-code`. Copy the **Client ID** and **Client Secret** now: the secret is shown once.
4. **Protect the hostname.** _Zero Trust → Access → Applications → Add → Self-hosted_: application
   domain `transit.<your-domain>`. Add a policy with action **Service Auth**, including the service
   token from step 3. Without this application, anyone who finds the URL could use the server, and
   your MoT key with it.
5. **In Bitwarden**, add the token from step 1 to project `transit` as secret
   `CLOUDFLARE_TUNNEL_TOKEN` (step 4), and your hostname as `ALLOWED_HOSTS`, with the value
   `localhost,127.0.0.1,transit.<your-domain>`. **On the server** (as `deploy`), run
   `transit-deploy`. It starts `cloudflared` whenever the token is set and waits for it to be
   healthy. If the token is wrong, the deploy fails, but the MCP server keeps running. In the
   dashboard, the tunnel shows _Healthy_.

Check from your laptop: without the headers you get a Cloudflare 403; with them, the MCP answers.

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://transit.<your-domain>/mcp        # 403 (Access)
```

The routes live in your Cloudflare account, not on the server. If you change the tunnel later, check
that _Public Hostname_ still lists only `transit.<your-domain>` → `HTTP mcp-server:3000`, and the website's if you did step 8.

To turn the public URL off, delete the `CLOUDFLARE_TUNNEL_TOKEN` secret in Bitwarden and run
`transit-deploy`, which removes `cloudflared`.

### 8. The website (optional)

The `website` container runs with every deploy, but nobody can reach it until you give it a hostname.

1. **Make its package public, once.** GitHub creates a new package as private, and the server pulls without a
   token. After the first CD run that publishes it: _your GitHub profile → Packages →
   `transportation-mcp/website` → Package settings → Change visibility → Public_, then re-run the failed
   `Deploy to production` job. Until then deploys stop at the pull, and the running version keeps serving.
2. **Route a hostname.** In the tunnel's _Public Hostname_ tab, the website can share the MCP server's hostname: set the
   path of the existing `transit.<your-domain>` → `mcp-server:3000` route to `^/mcp(/|$)`, then add a second route
   **below it** for the same hostname with no path, service type `HTTP`, URL `website:3002`. Someone who opens `/mcp`
   in a browser is sent to the website. Don't put Cloudflare Access on the website; on a shared hostname, limit the
   Access application of step 7 to the path `/mcp`.
3. **Set the address it shows.** In Bitwarden, add `PUBLIC_MCP_URL` with `https://transit.<your-domain>/mcp` (without it
   the page shows the default in `deploy/compose.yaml`), then
   run `transit-deploy`.
4. **Open the MCP server to everyone** before you share the website: it tells people they need no account and no
   password, and with the Access application of step 7 they get a 403. Without Access anyone can use the server,
   and your MoT key with it, so first add a rate limiting rule for `transit.<your-domain>` in Cloudflare
   (_Security → WAF → Rate limiting rules_).
5. **Keep the internal paths at the edge too.** Each server's health check is at `/internal/health`, and every
   server already answers any `/internal/*` request that came through Cloudflare with a plain 404, counts it
   (_Suspicious activity_ on the dashboard) and logs its path and ray id. As a second wall, have Cloudflare refuse
   them before they reach the server: in the tunnel's _Public Hostname_ tab, add a route for the same hostname with
   path `^/internal(/|$)` and service `http_status:404`, **above** the other two. If your dashboard doesn't offer
   that service type, use _Security → WAF → Custom rules_ instead: _URI Path_ starts with `/internal/` →
   _Block_ (that answers 403 instead of 404).
6. **Keep Cloudflare from adding cookies or scripts.** Leave _Web Analytics_ (automatic setup) and _Bot Fight Mode_
   off for the website's hostname. The page's policy blocks the analytics script anyway, but bot protection can set a
   `__cf_bm` cookie, and the page says there are none.

**Files for search engines, agents and security researchers.** Besides the pages, the website serves:

- `/sitemap.xml` and `/robots.txt` (below);
- `/llms.txt` ([llmstxt.org](https://llmstxt.org)): the project, the MCP address, the tools and the data sources in plain
  Markdown, for language models and agents;
- `/.well-known/security.txt` (RFC 9116): reports go to the repository's private vulnerability reporting. **Turn it
  on once**: GitHub, _Settings → Code security → Private vulnerability reporting → Enable_. Until then the link in the
  file leads to a page that says reporting is off;
- `/.well-known/gpc.json`: says the site honours Global Privacy Control, which it does.

All are built from the site's and the MCP server's addresses, so a move to a new domain changes them by itself.

**Search engines.** The website serves `/sitemap.xml` (both pages, each naming the other as its translation) and
`/robots.txt` (keeps crawlers out of `/internal/` and `/count/`, and points to the sitemap), both built from the
site's address: `PUBLIC_SITE_URL`, or by default the address in `PUBLIC_MCP_URL`. To be found sooner, add the site in
[Google Search Console](https://search.google.com/search-console) and submit `https://transit.<your-domain>/sitemap.xml`.

Check that no cookie is set, from your laptop:

```sh
curl -sI https://<your-domain>/ | grep -i set-cookie     # prints nothing
curl -s -o /dev/null -w '%{http_code}\n' https://<your-domain>/internal/health   # 404
```

## Using it

**Over the public URL** (after step 7). The Access service token goes in two headers:

```sh
claude mcp add --transport http israel-transit https://transit.<your-domain>/mcp \
  --header "CF-Access-Client-Id: <client id, ends in .access>" \
  --header "CF-Access-Client-Secret: <client secret>"
```

These headers are your password: anyone who has them can use the server. Clients that can't send custom
headers, such as claude.ai's custom connectors, can't pass a service token. They'd need a different
Access setup (an OAuth login), which this guide doesn't cover.

**Over SSH**, without Cloudflare:

```sh
ssh -N -L 3000:127.0.0.1:3000 deploy@<server-ip>      # leave running
claude mcp add --transport http israel-transit http://127.0.0.1:3000/mcp
```

## Day to day (server, as `deploy`)

```sh
transit-deploy                     # deploy the tip of main again (after changing a variable in Bitwarden)
transit-deploy <40-char sha>       # roll back or forward to a commit on main (one with Bitwarden support)
docker compose -p transit ps       # status and health
docker compose -p transit logs -f --tail=100 mcp-server   # or cloudflared
systemctl --user status docker transit   # rootless daemon and boot unit
```

The images are tagged `sha-<first 7 chars of the commit>`, so the commit you deploy must be one that CD
has published, which is every commit merged to `main`.

### Moving to a new domain

Everything that names the public address is a setting, so a move (say from `transit.<your-domain>` to
`transit-mcp.co.il`) changes no code, and the old and the new address work side by side until you turn the old one
off. The MoT key is bound to the server's IP, not to a domain, so the move doesn't touch it.

1. **Register the domain** at an Israeli registrar accredited for `.co.il` (Cloudflare's registrar doesn't sell
   `.co.il`). Nothing else at the registrar: no hosting, no DNS records.
2. **Add it to Cloudflare.** _Add a domain_, Free plan. At the registrar, replace the nameservers with the two
   Cloudflare shows, and wait until Cloudflare says the domain is _Active_.
3. **Give the new zone the old zone's protection.** The same rate limiting rule on `/mcp` (_Security → WAF → Rate
   limiting rules_), and _Bot Fight Mode_ and _Web Analytics_ off (step 8). A rule on the old zone doesn't cover
   the new one.
4. **Route the new hostname** in the tunnel's _Public Hostname_ tab, like step 8: `transit-mcp.co.il` with path
   `^/mcp(/|$)` → `HTTP mcp-server:3000`, then below it `transit-mcp.co.il` with no path → `HTTP website:3002`.
   Keep the old routes for now.
5. **In Bitwarden**, add the new hostname to `ALLOWED_HOSTS` (for example
   `localhost,127.0.0.1,transit.<your-domain>,transit-mcp.co.il`), set `PUBLIC_MCP_URL` to
   `https://transit-mcp.co.il/mcp`, and if `ALLOWED_ORIGINS` is set, add `https://transit-mcp.co.il` to it. Then run
   `transit-deploy`.
6. **Check** from your laptop: `https://transit-mcp.co.il/` shows the website with the new address in every app's
   steps, a tool call to `https://transit-mcp.co.il/mcp` answers, and
   `curl -sI https://transit-mcp.co.il/ | grep -i set-cookie` prints nothing.
7. **Send the old address to the new one.** In Bitwarden add `REDIRECT_FROM_HOSTS` = `transit.<your-domain>` and
   `REDIRECT_TO` = `https://transit-mcp.co.il`, and run `transit-deploy`. The website's pages on the old hostname
   then answer with a permanent redirect to the same path on the new one (browsers keep it for a day, so you can
   still take it back). `/mcp` keeps answering on the old hostname, so apps already set up with the old address
   go on working.
8. **Update the address where you shared it**: connector listings, posts, the MoT request.
9. **Later, retire the old address**, once Cloudflare's analytics for the old zone show (almost) no `/mcp`
   requests: remove it from `ALLOWED_HOSTS`, remove its two routes from the tunnel, and delete
   `REDIRECT_FROM_HOSTS` and `REDIRECT_TO` (or keep the redirect, and only the website route, for as long as you
   like).

### Backups

The only data the server can't download again is the train platforms it learns from live SIRI data
(`/app/.data/platforms.sqlite` on the `transit-data` volume). It stays empty and unused until
`MOT_SIRI_API_KEY` is set. Once a day the server writes a consistent copy next to it
(`platforms.backup.sqlite`, via SQLite's `VACUUM INTO`) and, when a bucket is set, uploads it as
`platforms/platforms-<date>.sqlite` and `platforms/latest.sqlite`.

To send it off the server, use a Cloudflare R2 bucket (free at this size):

1. In Cloudflare: _R2 → Create bucket_ `transit-backups`. Add a lifecycle rule that deletes objects
   under `platforms/platforms-` after 30 days.
2. _R2 → Manage API tokens → Create token_ with **Object Read & Write** on that bucket only.
3. In Bitwarden (project `transit`) add `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY`.
4. Also there, add `BACKUP_S3_ENDPOINT` (`https://<account id>.r2.cloudflarestorage.com`) and
   `BACKUP_S3_BUCKET` (`transit-backups`), then run `transit-deploy`.

To restore, copy a backup over the database while the server is stopped:

```sh
docker compose -p transit stop mcp-server
docker run --rm -v transit_transit-data:/data -v "$PWD":/in alpine \
  sh -c 'cp /in/platforms-<date>.sqlite /data/platforms.sqlite && rm -f /data/platforms.sqlite-wal /data/platforms.sqlite-shm && chown 65532:65532 /data/platforms.sqlite'
transit-deploy
```

### Metrics

`mcp-server`, `curlbus-relay` and `website` each send metrics to Grafana Cloud once a minute: how many times each tool
was called (`mcp-server`), and their container's CPU, memory and
network traffic. Nothing about users or their questions is
sent. The free plan is enough: well under 100 of its 10,000 series, kept for 14 days. To turn it on:

1. Create a free account at [grafana.com](https://grafana.com). In your stack's page, on the **OpenTelemetry**
   tile, choose _Configure_. Note the **OTLP endpoint URL** and the **instance ID**.
2. Create an **access policy** with the scopes `metrics:write` and `logs:write` only, and add a token to it. It is
   shown once.
3. In Bitwarden (project `transit`) add `GRAFANA_OTLP_URL` (`https://otlp-gateway-….grafana.net/otlp`),
   `GRAFANA_INSTANCE_ID` and `GRAFANA_TOKEN`, then run `transit-deploy`.
4. In Grafana: _Dashboards → New → Import_, upload `deploy/grafana/dashboard.json`, and pick your stack's
   Prometheus and Loki data sources.

If nothing shows up after two minutes, look for `sending metrics to Grafana failed` in
`docker compose -p transit logs mcp-server`. To turn metrics and logs off, delete the three variables and run
`transit-deploy`. If Grafana is unreachable the servers keep working, and the counts arrive with the next
send that succeeds. Grafana estimates totals between samples, so they can be off by a call or so.

`cloudflared` and `loopback` are third-party images, so they don't send metrics.

**What the website sends, by kind of file.** `website_sent_bytes_total` adds up the bytes of the response bodies
the website sent, by `type` (`page`, `css`, `js`, `font`, `image`, `not-found`, `other`) and, for pages,
`language` (`he`, `en`; `none` for everything else). `not-found` is answers to addresses that don't exist,
mostly scanners. It is a fixed set of series and says nothing about visitors. It counts only what reaches the
server: pages are sent with `no-cache`, so every visit reaches it, but files under `/assets/` are kept for a year
and Cloudflare answers most repeat requests for them from its cache, and those never arrive. The bodies are
counted before compression, which Cloudflare does on the way to the visitor. So this shows what to make smaller;
for the total bandwidth to visitors, use Cloudflare's own analytics (the zone's _Analytics & Logs → Traffic_).

**Traffic and cost.** `container_network_io_bytes_total` counts the bytes each container received and sent
(`direction`: `receive` or `transmit`). The website's container talks only to `cloudflared` and Grafana, so what it
sent is, closely, what the website sends out of the server. To estimate a month's cost, set the dashboard to the
last 7 days, multiply the website's "sent" by 30/7, and use your provider's price per GB (many include a free
amount). The provider's bill stays the exact number: it also has the tunnel's own overhead, image downloads, the
other containers and SSH. For `mcp-server` and `curlbus-relay` the count includes what they send each other, which
never leaves the server. Pages Cloudflare answers from its cache never reach the server, so they aren't counted.

After an update that changes the dashboard, import `deploy/grafana/dashboard.json` again (step 4) and overwrite.

### Logs

With the same three `GRAFANA_*` variables, `mcp-server`, `curlbus-relay` and `website` also send their log lines
to Grafana Cloud's Loki: warnings, errors and the info lines about starting, stopping, GTFS and timetable
downloads and backups. Debug lines never leave the server, and there is no line per request or tool call. The
container's own output (`docker compose -p transit logs`) keeps every line as before.

Before a line is sent, `@transit/logger` removes any field that could hold a visitor's details or a secret (names
like `ip`, `query`, `args`, `arguments`, `headers`, `authorization`, `token`, `cookie`, `password`, `key`, at any
depth), takes URL query strings and IPv4 addresses out of the text, and cuts long text. Lines go every 10
seconds, gzipped. While Grafana can't be reached, at most 1,000 lines wait in memory (the oldest are dropped,
and a line says how many), and retries slow down to once every 5 minutes.

**Already have a token from before logs?** In Grafana Cloud, _Administration → Cloud access policies_, edit
the policy and add the scope `logs:write`. The token stays the same, so nothing changes in Bitwarden. Until
then the servers print `sending logs to Grafana failed; still trying` once, and keep working.

In the dashboard, the _Logs_ data source is your stack's Loki (`grafanacloud-<stack>-logs`). The last two
panels show warnings and errors over time and the log lines; in _Explore_, `{service_name="mcp-server"}`
shows one server.

### Updates and reboots

Security updates install on their own every day (unattended-upgrades), but nothing ever reboots the server, so
a new kernel or libc only takes effect when you reboot it. `transit-host-status.timer` reports, a few minutes
after boot and then every 15 minutes, to the same Grafana stack as the containers (the same three `GRAFANA_*` variables
from Bitwarden, read with `bws run`):

- `host_reboot_required`: 1 when Ubuntu asks for a reboot (`/var/run/reboot-required` exists);
- `host_updates_pending{kind="security"|"other"}`: updates apt would install now;
- `host_kernel_outdated`: 1 when a newer kernel is installed than the one running;
- `host_uptime_seconds`: time since the last boot, and `host_boot_time_seconds`: when it booted;
- `container_running{service=…}`: 1 when a container of that compose service runs;
- `container_crash_restarts_total{service=…}`: times Docker restarted a container after it crashed or was
  killed for memory (`restart: unless-stopped`). A deploy or a reboot doesn't count; the totals are kept in
  `/var/lib/transit-host-status`.

The top row of the dashboard shows them: _Reboot needed_, _Pending updates_, _Kernel_ and _Up for_. It only
reports; when to reboot is yours (`sudo reboot`, best at night, when few people use the MCP). _No report_ means
it hasn't sent in two hours: check `journalctl -u transit-host-status -n 20`. It runs as `deploy` from root's
clone of `main` (nothing it reads needs root), and arrives with the next daily `transit-update`, so nothing has
to be run by hand.

**Crash, deploy or reboot?** Each server also sends `process_start_time_seconds` with its metrics, so every
start is in Grafana within a minute. The dashboard marks the time charts (toggles at the top): blue when a
server started, orange when Docker restarted one after a crash, red when the server rebooted. A blue marker
with neither is a deploy. _Restarts in the selected range_ counts the same, and _Containers running_ shows
what runs now.

```sh
systemctl list-timers transit-host-status.timer   # next run
journalctl -u transit-host-status -n 20           # output of the last runs
sudo systemctl start transit-host-status          # report now (after a reboot it runs by itself)
```

### Service alerts

The `get_service_alerts` tool (closed stops, detours, cancelled lines, train works) reads MoT's
service-alerts feed. It needs the MoT developer key, and it stays off, and unlisted, until both a key
and the feed URL are set:

1. Ask MoT for developer access to the alerts feed (the same request as the SIRI key, or added to it).
   With it comes the "ICD Service Alerts" document, which gives the feed's URL.
2. If MoT gave a key of its own for alerts, add it in Bitwarden as `MOT_ALERTS_API_KEY`; otherwise
   `MOT_SIRI_API_KEY` is used. The key is sent as the `Key` query parameter.
3. In Bitwarden add `MOT_ALERTS_URL` (the URL from the ICD, without `Key`), then run `transit-deploy`.

To revoke CI access, delete the `github-actions` line from `/home/deploy/.ssh/authorized_keys`.

Root-level updates (`sudo` for the commands that change things):

```sh
systemctl list-timers transit-update.timer        # next daily run
journalctl -u transit-update -n 50                # output of the last runs
sudo systemctl start transit-update               # run it now
```
