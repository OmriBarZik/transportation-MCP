# Deploying to the server

The production server is a small Ubuntu 26.04 VM (1 CPU, 1 GB RAM) with a fixed public IP. It runs
both images from GitHub Container Registry with Docker Compose, and every merge to `main` is deployed
to it automatically.

## How it works

```
merge to main ─► CI ─► publish images ─► deploy job ──ssh──► transit-deploy <sha>      (as deploy)
                       ghcr.io/…:sha-<commit>               │ git checkout <sha>
                                                             │ that commit's deploy/deploy.sh:
                                                             │   sync transit.service, new settings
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
  brings them. New settings in `transit.env.example` are appended to `transit.env` commented out, so a
  deploy never changes your settings.
- **As root, after every deploy and daily:** `transit-update` runs `deploy/bootstrap.sh update` from
  a root-owned clone of `main` (`/usr/local/lib/transit/repo`). Root never runs code from the
  deploy-writable checkout. This applies packages, Docker, AppArmor, ufw, the launcher itself and the
  SSH hardening. It never touches keys, passwords or `transit.env`. SSH changes are validated with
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
- **No registry token.** The repository and both GHCR packages are public, so the server pulls
  anonymously. If the packages are ever made private, run `docker login ghcr.io` as `deploy` with a
  fine-grained token that only has `read:packages`.
- **Secrets only in Bitwarden.** The two secrets, the MoT SIRI key and the Cloudflare Tunnel token,
  live only in **Bitwarden Secrets Manager** (step 4), never in git, GitHub or a file on the server.
  `deploy/stack.sh` starts the stack with `bws run`, which hands them to compose as environment
  variables. The only credential on the server is a read-only access token in `/opt/transit/bws.token`:
  mode 600, readable only by `deploy`. Without it nothing starts, and a deploy refuses to run if a
  secret is set in `/opt/transit/transit.env`, which holds only settings. The `bws` CLI is installed by
  `bootstrap.sh` at a pinned version, checked against a pinned sha256, and kept in place by
  `transit-update`.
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
| `/opt/transit/transit.env`       | Settings that are not secret (edit this one)                 |
| `/opt/transit/bws.token`         | Bitwarden machine-account access token (step 4, mode 600)    |
| `/opt/transit/.env`              | `IMAGE_TAG` of the running deploy                            |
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
- clones the repo to `/opt/transit/repo` and creates `transit.env`;
- sets up rootless Docker for `deploy` (`dockerd-rootless-setuptool.sh`, lingering, and an AppArmor
  profile for `rootlesskit`, which Ubuntu requires);
- enables ufw (SSH only, rate-limited), unattended upgrades and the kernel hardening settings;
- installs the deploy launcher and the automatic root-level updates (`transit-update.timer` and
  `transit-update.path`);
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

### 4. Secrets in Bitwarden Secrets Manager (required)

The secrets, the MoT SIRI key and the Cloudflare Tunnel token, live **only** in a Bitwarden project:
nothing starts without it, and a deploy refuses to run if either secret is set in `transit.env`. The
server keeps only an access token that can **read** that one project. In the
[Bitwarden web app](https://vault.bitwarden.com) (or `vault.bitwarden.eu` if your account is in the EU
cloud):

1. **Create a free organization.** _New organization_, plan **Free**, and tick **Secrets Manager**
   (Secrets Manager's free plan: 2 users, 3 projects, 3 machine accounts, no card). If you already
   have an organization, turn on Secrets Manager in its _Billing → Subscription_ instead.
2. **Create the project.** Switch to **Secrets Manager** (product switcher, top right) → _New →
   Project_, name it `transit`. Open it and copy its **id** from the address bar
   (`…/projects/<id>/secrets`; it looks like `1b2c3d4e-…-…`).
3. **Add the secrets**, in project `transit`: _New → Secret_. The **name** is the variable name, so type
   it exactly:

   | Name                          | Value                                                                               |
   | ----------------------------- | ----------------------------------------------------------------------------------- |
   | `MOT_SIRI_API_KEY`            | Your MoT SIRI key (leave out the secret if you don't have one: curlbus is used)     |
   | `MOT_ALERTS_API_KEY`          | Optional: only if MoT gave a separate key for service alerts (see "Service alerts") |
   | `CLOUDFLARE_TUNNEL_TOKEN`     | The tunnel token from step 7 (add it then; without it there is no public URL)       |
   | `BACKUP_S3_ACCESS_KEY_ID`     | Optional: the backup bucket's access key (see "Backups" below)                      |
   | `BACKUP_S3_SECRET_ACCESS_KEY` | Optional: the backup bucket's secret key                                            |

   Don't create two secrets with the same name in the project: `bws run` then refuses to start.
   Settings that aren't secret (`ALLOWED_HOSTS`, `LOG_LEVEL`, …) stay in `transit.env`.

4. **Create a read-only machine account.** _New → Machine account_, name it `transit-server`. In its
   _Projects_ tab add `transit` with permission **Can read** (not _Can read, write_). Give it no other
   project.
5. **Create the access token.** In the machine account's _Access tokens_ tab: _Create access token_,
   name `kamatera`, expiry _Never_ (or a date, and repeat these steps before it). Copy the token now:
   it is shown only once. It is a password for these secrets: don't paste it into chat, email, a git
   repository or GitHub.
6. **Put it on the server** (as `deploy`). `cat` reads what you paste, so the token stays out of your
   shell history:

   ```sh
   (umask 077; cat > /opt/transit/bws.token)   # paste the token, Enter, then Ctrl-D
   chmod 600 /opt/transit/bws.token
   ls -l /opt/transit/bws.token                # -rw------- 1 deploy deploy
   nano /opt/transit/transit.env
   ```

   In `transit.env`, set `BWS_PROJECT_ID=<the project id from step 2>`. If your account is in the EU
   cloud, also set `BWS_SERVER_URL=https://vault.bitwarden.eu`. On a server set up before Bitwarden,
   these lines are there commented out (`# BWS_PROJECT_ID=`): remove the `# `. Then **delete** the
   `MOT_SIRI_API_KEY` and `CLOUDFLARE_TUNNEL_TOKEN` lines, so the only copies are in Bitwarden.

7. **Check it works:**

   ```sh
   export BWS_ACCESS_TOKEN="$(cat /opt/transit/bws.token)"    # add BWS_SERVER_URL=… for the EU cloud
   bws project list --output table                  # shows transit and its id
   bws secret list <project id> --output json | grep '"key"'   # names only; without grep it prints the values
   unset BWS_ACCESS_TOKEN
   transit-deploy                                   # the first deploy on a new server; every service healthy
   docker compose -p transit ps
   docker compose -p transit logs --tail=50 mcp-server   # SIRI in use, if you added the key
   ```

   With the tunnel token in Bitwarden, the tunnel also shows _Healthy_ in the Cloudflare dashboard.

From then on, every deploy and every boot (`transit.service`) reads the secrets from Bitwarden. If
Bitwarden can't be reached or the token is refused, the deploy fails and nothing is restarted, so the
running containers keep the secrets they had. At boot, the containers start with the secrets they had,
and `transit.service` retries every 30 s. To change a secret, edit it in Bitwarden and run
`transit-deploy`.

- **Revoke the server's access:** delete the access token in the machine account's _Access tokens_ tab.
- **Rotate the token:** create a new one, overwrite `/opt/transit/bws.token` as above, run
  `transit-deploy`, then delete the old token in Bitwarden.
- Docker keeps each container's environment, so `docker inspect` as `deploy` still shows the secrets
  of the running containers.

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
`Deploy to production` job should finish with both services `healthy`.

### 7. Public URL with Cloudflare (optional)

Gives the MCP a URL like `https://transit.<your-domain>/mcp`, protected by Cloudflare Access. The domain
must be on Cloudflare. All of this is in the [Cloudflare dashboard](https://one.dash.cloudflare.com):

1. **Create the tunnel.** _Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared_, name it
   `transit`. On the install page, choose _Docker_ and copy only the token (the long string after
   `--token`). Don't run the command shown: compose runs cloudflared.
2. **Route the hostname.** In the tunnel's _Public Hostname_ tab, add hostname `transit` on your domain,
   service type `HTTP`, URL `mcp-server:3000`. This creates the DNS record for you. Besides the
   website's route ("Website" below), this must be the tunnel's **only** route:
   - no `SSH` or `TCP` service, and no route to `localhost`, the host or the server's IP;
   - no other public hostnames;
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
   `CLOUDFLARE_TUNNEL_TOKEN` (step 4). **On the server** (as `deploy`), add your hostname to
   `/opt/transit/transit.env`:

   ```sh
   ALLOWED_HOSTS=localhost,127.0.0.1,transit.<your-domain>
   ```

   then run `transit-deploy`. It starts `cloudflared` whenever the token is set and waits for it to be
   healthy. If the token is wrong, the deploy fails, but the MCP server keeps running. In the
   dashboard, the tunnel shows _Healthy_.

Check from your laptop: without the headers you get a Cloudflare 403; with them, the MCP answers.

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://transit.<your-domain>/mcp        # 403 (Access)
```

The routes live in your Cloudflare account, not on the server. If you change the tunnel later, check
that _Public Hostname_ lists only `transit.<your-domain>` → `HTTP mcp-server:3000` and, if you set up
the website, its hostname → `HTTP website:3002`.

To turn the public URL off, delete the `CLOUDFLARE_TUNNEL_TOKEN` secret in Bitwarden and run
`transit-deploy`, which removes `cloudflared`.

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
transit-deploy                     # deploy the tip of main again (after editing transit.env or a Bitwarden secret)
transit-deploy <40-char sha>       # roll back or forward to a commit on main (one with Bitwarden support)
docker compose -p transit ps       # status and health
docker compose -p transit logs -f --tail=100 mcp-server   # or cloudflared
systemctl --user status docker transit   # rootless daemon and boot unit
```

The images are tagged `sha-<first 7 chars of the commit>`, so the commit you deploy must be one that CD
has published, which is every commit merged to `main`.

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
4. In `transit.env` set `BACKUP_S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com` and
   `BACKUP_S3_BUCKET=transit-backups`, then `transit-deploy`.

To restore, copy a backup over the database while the server is stopped:

```sh
docker compose -p transit stop mcp-server
docker run --rm -v transit_transit-data:/data -v "$PWD":/in alpine \
  sh -c 'cp /in/platforms-<date>.sqlite /data/platforms.sqlite && rm -f /data/platforms.sqlite-wal /data/platforms.sqlite-shm && chown 65532:65532 /data/platforms.sqlite'
transit-deploy
```

### Website

The `website` container serves a public page (Hebrew at `/`, English at `/en`): what the project is,
where the data comes from, and how to connect an agent. It has no secrets, no scripts and no cookies,
and it reads only the `SITE_*` settings. It gets its own hostname on the same tunnel, so the MCP
hostname, its Cloudflare Access application and its `ALLOWED_HOSTS` guard stay as they are.

1. **Pick the hostname.** The site's domain is a setting, not code; any domain on your Cloudflare
   account works (for example the apex of a project domain, `<project-domain>`, with the MCP on
   `mcp.<project-domain>`).
2. **Route it.** In the tunnel's _Public Hostname_ tab: _Add a public hostname_, your site hostname,
   service type `HTTP`, URL `website:3002`. Don't put a Cloudflare Access application on it: it's
   the public page.
3. **On the server**, in `/opt/transit/transit.env` (a deploy adds these lines commented out):

   ```sh
   SITE_PUBLIC_URL=https://<site hostname>
   SITE_MCP_URL=https://<MCP hostname>/mcp
   # optional: SITE_SOURCE_URL=https://github.com/<owner>/<repo>
   ```

   then `transit-deploy`. Without them the site still works; it shows a placeholder for the MCP address
   and has no absolute links for social previews.

Check: `curl -sI https://<site hostname>/ | grep -i content-security-policy`. To preview how a link
will look when shared, paste it into a social network's post preview (or a card validator).

The MCP hostname shown on the site is protected by Cloudflare Access (step 7.4), so people can't
connect with it until that is changed. Making the MCP open to everyone is a separate decision (it
spends your MoT key's quota on their requests).

### Service alerts

The `get_service_alerts` tool (closed stops, detours, cancelled lines, train works) reads MoT's
service-alerts feed. It needs the MoT developer key, and it stays off, and unlisted, until both a key
and the feed URL are set:

1. Ask MoT for developer access to the alerts feed (the same request as the SIRI key, or added to it).
   With it comes the "ICD Service Alerts" document, which gives the feed's URL.
2. If MoT gave a key of its own for alerts, add it in Bitwarden as `MOT_ALERTS_API_KEY`; otherwise
   `MOT_SIRI_API_KEY` is used. The key is sent as the `Key` query parameter.
3. In `transit.env` set `MOT_ALERTS_URL=<the URL from the ICD, without Key>`, then `transit-deploy`.

To revoke CI access, delete the `github-actions` line from `/home/deploy/.ssh/authorized_keys`.

Root-level updates (`sudo` for the commands that change things):

```sh
systemctl list-timers transit-update.timer        # next daily run
journalctl -u transit-update -n 50                # output of the last runs
sudo systemctl start transit-update               # run it now
```
