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
                                                             │   stack.sh: bws run → compose pull, up --wait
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
  only a full commit sha that is on `main`, then pulls those images and restarts the stack, and waits
  until both health checks pass. If they don't pass, the job fails.
  - Why this option: it deploys seconds after the images exist, a failed deploy shows up red in the
    Actions tab, and it adds no new software on the server. A pull-based updater (Watchtower or a
    polling timer) would need nothing from GitHub, but it deploys late, fails silently, and adds one
    more component to keep updated.
- **No registry token.** The repository and both GHCR packages are public, so the server pulls
  anonymously. If the packages are ever made private, run `docker login ghcr.io` as `deploy` with a
  fine-grained token that only has `read:packages`.
- **Secrets never go to git or GitHub.** The two secrets, the MoT SIRI key and the Cloudflare Tunnel
  token, come from **Bitwarden Secrets Manager** once you set it up (step 8). `deploy/stack.sh` starts
  the stack with `bws run`, which hands them to compose as environment variables. The only thing on the
  server is a read-only access token in `/opt/transit/bws.token`: mode 600, readable only by `deploy`.
  Until that file exists, the secrets are read from `/opt/transit/transit.env` (also mode 600, owned by
  `deploy`), which always holds the settings that are not secret. The `bws` CLI is installed by
  `bootstrap.sh` at a pinned version, checked against a pinned sha256, and kept in place by
  `transit-update`.
- **Nothing listens publicly except SSH.** ufw allows only OpenSSH. The MCP endpoint is published on
  `127.0.0.1:3000` only (for an SSH tunnel). The public URL is a **Cloudflare Tunnel**: `cloudflared`
  connects _out_ to Cloudflare, so no inbound port is opened and the server's IP is not exposed, and
  **Cloudflare Access** lets through only requests that carry your service token. The relay has no
  published port. `/mcp` also refuses unknown `Host` names and any browser `Origin` (DNS-rebinding
  protection; `ALLOWED_HOSTS` / `ALLOWED_ORIGINS`).
- **Nothing runs as root.** Docker is installed **rootless**: the daemon runs as the unprivileged
  `deploy` user (a systemd user service), the root daemon is disabled and masked, and nobody is in the
  `docker` group. Every service also sets `user: "65532:65532"` (distroless `nonroot`) in compose, with a
  read-only filesystem, all capabilities dropped and `no-new-privileges`. A container escape, or a
  leaked CI key, therefore lands as an unprivileged user rather than root.
- **Starts on boot.** `deploy` has lingering enabled, so its rootless Docker daemon starts at boot and
  restarts the containers (`restart: unless-stopped`). The `transit.service` user unit runs
  `docker compose up` at boot as well.
- **SSH.** Keys only, no root login, and only post-quantum hybrid key exchange
  (`mlkem768x25519-sha256`, `sntrup761x25519-sha512`), so recorded traffic can't be decrypted later by
  a quantum computer. Your SSH client must be **OpenSSH 9.0 or newer** (see step 3). The GitHub runner's
  OpenSSH supports `sntrup761x25519-sha512`.
- **The rest.** Unattended security upgrades are on, and Docker logs are rotated. 2 GB of swap is added
  because the server has 1 GB of RAM.

| Path on the server               | What                                                         |
| -------------------------------- | ------------------------------------------------------------ |
| `/opt/transit/repo`              | Clone of this repo, checked out at the deployed commit       |
| `/opt/transit/transit.env`       | Settings, and the secrets until Bitwarden is used            |
| `/opt/transit/bws.token`         | Bitwarden machine-account access token (step 8, mode 600)    |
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
- enables ufw and unattended upgrades;
- installs the deploy launcher and the automatic root-level updates (`transit-update.timer` and
  `transit-update.path`);
- runs a first deploy of the current `main`, which installs the `transit.service` user unit.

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
login, allows only the post-quantum key exchanges this server's OpenSSH offers, asks for confirmation,
validates the config with `sshd -t`, and only then reloads SSH. Run `ssh deploy@<server-ip>` once more from a new
terminal before you close the root session. From now on, log in as `deploy` and use `sudo`.

### 4. Add the MoT SIRI key (server, logged in as `deploy`)

```sh
nano /opt/transit/transit.env      # MOT_SIRI_API_KEY=...
transit-deploy                     # restart with the new settings
```

To keep it in Bitwarden instead, skip this step and do step 8.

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
- Add two **environment secrets**:

| Name                 | Value                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `DEPLOY_SSH_KEY`     | Full contents of the private `transit-deploy` file, including the `-----BEGIN`/`END` lines |
| `DEPLOY_KNOWN_HOSTS` | The line `add-ci-key` printed: `<server-ip> ssh-ed25519 AAAA...`                           |

Then go to **Settings → Secrets and variables → Actions → Variables → New repository variable**:

| Name          | Value         |
| ------------- | ------------- |
| `DEPLOY_HOST` | `<server-ip>` |

`DEPLOY_HOST` must be a **repository** variable, not an environment variable, because the job's `if:`
reads it before the environment is loaded. Until it is set, the deploy job is skipped and CD stays green.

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
   service type `HTTP`, URL `mcp-server:3000`. This creates the DNS record for you. This must be the
   tunnel's **only** route:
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
5. **On the server** (as `deploy`), add to `/opt/transit/transit.env`:

   ```sh
   CLOUDFLARE_TUNNEL_TOKEN=<token from step 1>
   ALLOWED_HOSTS=localhost,127.0.0.1,transit.<your-domain>
   ```

   With Bitwarden (step 8), put the token there as `CLOUDFLARE_TUNNEL_TOKEN` instead, and set only
   `ALLOWED_HOSTS` here.

   then run `transit-deploy`. It starts `cloudflared` whenever the token is set and waits for it to be
   healthy. If the token is wrong, the deploy fails, but the MCP server keeps running. In the
   dashboard, the tunnel shows _Healthy_.

Check from your laptop: without the headers you get a Cloudflare 403; with them, the MCP answers.

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://transit.<your-domain>/mcp        # 403 (Access)
```

The routes live in your Cloudflare account, not on the server. If you change the tunnel later, check
that _Public Hostname_ still lists exactly one route: `transit.<your-domain>` → `HTTP mcp-server:3000`.

To turn the public URL off, empty `CLOUDFLARE_TUNNEL_TOKEN` (in `transit.env`, or delete it in
Bitwarden) and run `transit-deploy`, which removes `cloudflared`.

### 8. Secrets in Bitwarden Secrets Manager (optional)

Moves the MoT SIRI key and the Cloudflare Tunnel token out of `transit.env` and into a Bitwarden
project. The server keeps only an access token that can **read** that one project. In the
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

   | Name                      | Value                                                          |
   | ------------------------- | -------------------------------------------------------------- |
   | `MOT_SIRI_API_KEY`        | Your MoT SIRI key (leave out the secret if you don't have one) |
   | `CLOUDFLARE_TUNNEL_TOKEN` | The tunnel token from step 7 (leave it out for no public URL)  |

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
   cloud, also set `BWS_SERVER_URL=https://vault.bitwarden.eu`. Then empty the two secrets there
   (`MOT_SIRI_API_KEY=` and `CLOUDFLARE_TUNNEL_TOKEN=`), so the only copies are in Bitwarden.

   If the deploy that added `BWS_PROJECT_ID` to `transit.env` ran before you edit it, the line is
   there commented out (`# BWS_PROJECT_ID=`): remove the `# `.

7. **Check it works:**

   ```sh
   export BWS_ACCESS_TOKEN="$(cat /opt/transit/bws.token)"    # add BWS_SERVER_URL=… for the EU cloud
   bws project list --output table                  # shows transit and its id
   bws secret list <project id> --output json | grep '"key"'   # names only; without grep it prints the values
   unset BWS_ACCESS_TOKEN
   transit-deploy                                   # every service healthy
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
- **Go back to `transit.env`:** put the secrets back in `transit.env`, run `rm /opt/transit/bws.token`,
  then `transit-deploy`.
- Docker keeps each container's environment, so `docker inspect` as `deploy` still shows the secrets
  of the running containers. That was true with `transit.env` as well.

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
transit-deploy <40-char sha>       # roll back or forward to any commit on main
docker compose -p transit ps       # status and health
docker compose -p transit logs -f --tail=100 mcp-server   # or cloudflared
systemctl --user status docker transit   # rootless daemon and boot unit
```

The images are tagged `sha-<first 7 chars of the commit>`, so the commit you deploy must be one that CD
has published, which is every commit merged to `main`.

To revoke CI access, delete the `github-actions` line from `/home/deploy/.ssh/authorized_keys`.

Root-level updates (`sudo` for the commands that change things):

```sh
systemctl list-timers transit-update.timer        # next daily run
journalctl -u transit-update -n 50                # output of the last runs
sudo systemctl start transit-update               # run it now
```
