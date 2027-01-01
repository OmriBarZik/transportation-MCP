import { toolPath } from "./pinned-tool.ts";
import { REPO, shellScripts } from "./shell-scripts.ts";
import type { PinnedTool } from "./pinned-tool.types.ts";

const VERSION = "3.15.0";
const RELEASE = `https://github.com/mvdan/sh/releases/download/v${VERSION}/shfmt_v${VERSION}`;

/** shfmt. The SHA-256s are the ones GitHub shows next to the files of the release. */
const SHFMT: PinnedTool = {
  name: "shfmt",
  version: VERSION,
  downloads: {
    "darwin-arm64": {
      url: `${RELEASE}_darwin_arm64`,
      sha256: "f47c095e05b61181986ae2043ff5025b6b7232ac194a75f519ab3f8e364653a9",
    },
    "darwin-x64": {
      url: `${RELEASE}_darwin_amd64`,
      sha256: "443074cbeda9421d3733e33f2600f918f92a0e3386dfd012379a7c933f06e89d",
    },
    "linux-arm64": {
      url: `${RELEASE}_linux_arm64`,
      sha256: "80d76b688845a088c186a33842ab92678de473535e8c4a52a8777d0c69bd435a",
    },
    "linux-x64": {
      url: `${RELEASE}_linux_amd64`,
      sha256: "f2492d84c0608cccadabf7b1f94f0b669352f17c5d19ecac5f1418b6835f5e41",
    },
  },
};

/** How the scripts look: two spaces, `case` branches indented, and a line that goes on starts with its && or ||. */
const STYLE = ["--indent=2", "--case-indent", "--binary-next-line"];

/**
 * `bun run fmt:shell`: format every shell script of the repository in place, naming
 * the ones that changed. With --check, show what would change, and fail if anything would.
 */
async function main(): Promise<number> {
  const isCheck = Bun.argv.includes("--check");
  const scripts = await shellScripts(REPO);
  const shfmt = await toolPath(SHFMT);
  const action = isCheck ? ["--diff"] : ["--list", "--write"];
  const { exited } = Bun.spawn([shfmt, ...STYLE, ...action, ...scripts], {
    cwd: REPO,
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await exited;
  if (code === 0) {
    process.stdout.write(`shfmt ${VERSION}: ${scripts.length} scripts are formatted\n`);
  } else if (isCheck) {
    process.stderr.write("To fix it: bun run fmt:shell\n");
  }
  return code;
}

process.exitCode = await main();
