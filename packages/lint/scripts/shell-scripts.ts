import { join } from "node:path";

/** The repository's root folder. */
export const REPO = new URL("../../../", import.meta.url).pathname;

/** The first line of a script that sh or bash (or dash, ksh) runs. */
const SHELL_SHEBANG = /^#!.*\b(?:ba|da|k)?sh\b/;

/** Whether a file is a shell script: by its name, or by its first line (deploy/transit-deploy). */
async function isShellScript(path: string): Promise<boolean> {
  const file = Bun.file(path);
  // git also lists files that were deleted but not committed yet.
  if (!(await file.exists())) {
    return false;
  }
  return path.endsWith(".sh") || SHELL_SHEBANG.test(await file.slice(0, 100).text());
}

/** Every shell script in a repository, by its path from the root: what git tracks, and new files it doesn't ignore. */
export async function shellScripts(root: string): Promise<string[]> {
  const listed = await Bun.$`git ls-files -z --cached --others --exclude-standard`
    .cwd(root)
    .quiet()
    .text();
  const paths = listed.split("\0").filter((path) => path !== "");
  const areScripts = await Promise.all(paths.map((path) => isShellScript(join(root, path))));
  return paths.filter((_path, index) => areScripts[index]).toSorted();
}
