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
                                                             │   docker compose pull && up --wait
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
- **Secrets stay on the server.** `/opt/transit/transit.env` (mode 600, owned by `deploy`) holds the MoT
  SIRI key and settings. It is never committed and never sent to GitHub.
- **Only SSH is open to the world; HTTPS only to Cloudflare.** ufw allows OpenSSH, and port 443 only
  from [Cloudflare's IP ranges](https://www.cloudflare.com/ips/). Each `transit-update` run refreshes
  that list, and keeps the current rules if it can't fetch it. The public URL is a **proxied
  (orange-cloud) Cloudflare DNS record**, so the server's IP is hidden behind Cloudflare. **Caddy**
  terminates TLS on 443 with a Cloudflare Origin CA certificate, and with **Authenticated Origin
  Pulls** it accepts only TLS clients that present Cloudflare's origin-pull certificate. **Cloudflare
  Access** then lets through only requests that carry your service token. The MCP endpoint itself is
  published on `127.0.0.1:3000` only (for an SSH tunnel), and the relay has no published port. `/mcp` also refuses unknown `Host` names and any browser `Origin` (DNS-rebinding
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
| `/opt/transit/transit.env`       | Secrets and settings (edit this one)                         |
| `/opt/transit/.env`              | `IMAGE_TAG` and `COMPOSE_PROFILES` of the running deploy     |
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

Gives the MCP a URL like `https://transit.<your-domain>/mcp`, behind Cloudflare's proxy and protected by
Cloudflare Access. The domain must be on Cloudflare. Do steps 1 to 5 in the
[Cloudflare dashboard](https://dash.cloudflare.com), for your domain:

1. **DNS record.** _DNS → Records → Add record_: type **A**, name `transit`, IPv4 address = the
   server's IP, proxy status **Proxied** (orange cloud). Add only this A record: no AAAA record, because
   Caddy listens on IPv4 only, and no record of any kind that points at the server without the proxy.
   - **SSH is never proxied.** Keep connecting with `ssh deploy@<server-ip>`. Cloudflare's proxy
     carries only HTTP(S), so `transit.<your-domain>` can't be used for SSH, and the proxied record
     doesn't reveal the IP.
2. **Encryption mode.** _SSL/TLS → Overview_: **Full (strict)**.
3. **Origin certificate.** _SSL/TLS → Origin Server → Create Certificate_: let Cloudflare generate the
   key, hostname `transit.<your-domain>`, validity 15 years. Copy the **Origin Certificate** and the
   **Private Key**: the key is shown only once.
4. **Authenticated Origin Pulls.** _SSL/TLS → Origin Server → Authenticated Origin Pulls_: turn the
   **Global** toggle **On**.
   - Caddy refuses every TLS client without Cloudflare's origin-pull certificate. Until this is on,
     Cloudflare's own requests fail too (error 525/526).
   - Cloudflare's global origin-pull certificate is shared by all Cloudflare customers. Requests that
     come through someone else's Cloudflare zone also get a 404, because Caddy and the MCP server
     check the hostname. For a certificate that only your zone uses, set up zone-level Authenticated
     Origin Pulls with your own CA instead.
5. **Access.** _Zero Trust → Access → Service auth → Service Tokens → Create_, named `claude-code`.
   Copy the **Client ID** and **Client Secret** now: the secret is shown once. Then _Zero Trust →
   Access → Applications → Add → Self-hosted_, application domain `transit.<your-domain>`, with a policy
   whose action is **Service Auth** and which includes that service token. Without this application,
   anyone who finds the URL could use the server, and your MoT key with it.
6. **On the server**, as `deploy`: save the certificate and key from step 3, and set the hostname.

   ```sh
   mkdir -p /opt/transit/tls
   nano /opt/transit/tls/origin.pem          # paste the Origin Certificate
   nano /opt/transit/tls/origin.key          # paste the Private Key
   nano /opt/transit/transit.env             # set the two lines below
   #   PUBLIC_HOSTNAME=transit.<your-domain>
   #   ALLOWED_HOSTS=localhost,127.0.0.1,transit.<your-domain>
   transit-deploy
   ```

   `transit-deploy` starts Caddy once the hostname and both files are there, and waits for it to be
   healthy. If anything is missing, it says what and starts everything else. Caddy runs as an
   unprivileged user, so `transit-deploy` makes `tls/` readable inside `/opt/transit`, which only
   `deploy` can open.

Check from your laptop. Without the Access headers you get a 403 from Cloudflare. Straight to the
server's IP, the connection is refused, because only Cloudflare may connect to 443.

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://transit.<your-domain>/mcp        # 403 (Access)
curl -sk --max-time 5 https://<server-ip>/ ; echo "exit $?"                        # fails (ufw)
```

To turn the public URL off, empty `PUBLIC_HOSTNAME` and run `transit-deploy`, which removes Caddy. Then
delete the DNS record.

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
transit-deploy                     # deploy the tip of main again (e.g. after editing transit.env)
transit-deploy <40-char sha>       # roll back or forward to any commit on main
docker compose -p transit ps       # status and health
docker compose -p transit logs -f --tail=100 mcp-server   # or caddy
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
