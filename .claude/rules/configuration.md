# Configuration: every production variable lives in Bitwarden

**Bitwarden Secrets Manager is the one place for every variable passed to the production server, secret or
not.** This applies to every server and container, existing and new.

1. Never add an env file, or a step that has someone edit a setting on the server. `deploy/stack.sh` puts the
   Bitwarden project's variables in compose's environment (`bws run`).
2. To add a variable: declare it in the server's `src/config.ts`, list it under that service's `environment` in
   both `deploy/compose.yaml` and the local `compose.yaml` as `NAME: ${NAME:-}`, and document it in `README.md` (and in `DEPLOY.md` if it needs
   setup). `deploy/test/compose.test.ts` fails if it is missing from either.
3. A service lists only the variables it uses, so it never sees another service's secrets. No `env_file`.
4. An unset variable must leave the server working with a safe default.
5. Values that are the same everywhere (ports, addresses inside the compose network) are written in
   `compose.yaml` or the Dockerfile. They are not variables to set.

What can't be in Bitwarden: the token that opens it (`/opt/transit/bws.token`), `bws`'s own server address (EU
cloud only), the image tags in `/opt/transit/.env` (written by each deploy) and the `DEPLOY_*` secrets GitHub uses to reach the server.

## On your own computer

Running locally never needs Bitwarden. Values are optional and come from the shell or from a `.env` file, which git
ignores: the one in the repository root for `docker compose up`, or the one in `servers/<name>/` for
`bun run start`. Each has an `.env.example`.
