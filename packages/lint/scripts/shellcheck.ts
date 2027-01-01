import { toolPath } from "./pinned-tool.ts";
import { REPO, shellScripts } from "./shell-scripts.ts";
import type { PinnedTool } from "./pinned-tool.types.ts";

const VERSION = "0.12.0";
const RELEASE = `https://github.com/koalaman/shellcheck/releases/download/v${VERSION}/shellcheck-v${VERSION}`;

/** ShellCheck. The SHA-256s are the ones GitHub shows next to the files of the release. */
const SHELLCHECK: PinnedTool = {
  name: "shellcheck",
  version: VERSION,
  pathInArchive: `shellcheck-v${VERSION}/shellcheck`,
  downloads: {
    "darwin-arm64": {
      url: `${RELEASE}.darwin.aarch64.tar.gz`,
      sha256: "c014f7e5f766d68c9ce6f2cd322f8c2b7e531dc7ad7f008b30ec76b6d606a307",
    },
    "darwin-x64": {
      url: `${RELEASE}.darwin.x86_64.tar.gz`,
      sha256: "5d7d970bb3b1f4bbc085bb832931732628969873df9e13678cd0204ab540fc65",
    },
    "linux-arm64": {
      url: `${RELEASE}.linux.aarch64.tar.gz`,
      sha256: "67c620344c90f87fe229844d537bc45499c9e6bb93efeb136d0ccf05b6f51aed",
    },
    "linux-x64": {
      url: `${RELEASE}.linux.x86_64.tar.gz`,
      sha256: "11b3672390576d2dc9d7172d52d51a90f917100b07e0f840a1a96bcc6bc9294e",
    },
  },
};

/** `bun run lint:shell`: check every shell script of the repository. Any finding, a note too, fails. */
async function main(): Promise<number> {
  const scripts = await shellScripts(REPO);
  const shellcheck = await toolPath(SHELLCHECK);
  const { exited } = Bun.spawn([shellcheck, ...scripts], {
    cwd: REPO,
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await exited;
  if (code === 0) {
    process.stdout.write(`shellcheck ${VERSION}: ${scripts.length} scripts, nothing found\n`);
  }
  return code;
}

process.exitCode = await main();
