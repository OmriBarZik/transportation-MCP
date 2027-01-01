import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shellScripts } from "../scripts/shell-scripts.ts";

const FILES = {
  "deploy/tracked.sh": "#!/usr/bin/env bash\n",
  "deploy/no-extension": "#!/usr/bin/env bash\n",
  "deploy/posix": "#!/bin/sh -e\n",
  "new.sh": "echo no first line\n",
  "deploy/deleted.sh": "#!/usr/bin/env bash\n",
  "ignored/skipped.sh": "#!/usr/bin/env bash\n",
  "tool.ts": "#!/usr/bin/env bun\n",
  "notes.md": "Run it with #!/usr/bin/env bash\n",
  empty: "",
  ".gitignore": "ignored/\n",
};

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "shell-scripts-"));
  for (const [path, text] of Object.entries(FILES)) {
    await Bun.write(join(root, path), text);
  }
  await Bun.$`git init --quiet && git add deploy tool.ts && rm deploy/deleted.sh`.cwd(root).quiet();
});

afterAll(async () => {
  await rm(root, { recursive: true });
});

test("shellScripts finds scripts by name or first line, new ones too, and nothing else", async () => {
  expect(await shellScripts(root)).toEqual([
    "deploy/no-extension",
    "deploy/posix",
    "deploy/tracked.sh",
    "new.sh",
  ]);
});
