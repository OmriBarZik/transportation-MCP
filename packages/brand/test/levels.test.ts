import { Glob } from "bun";
import { expect, test } from "bun:test";

const SOURCE = new URL("../src/", import.meta.url).pathname;
/** What a component of each level may be made of. An organism may hold anything, other organisms too. */
const MADE_OF: Readonly<Record<string, readonly string[]>> = {
  atoms: [],
  molecules: ["atoms"],
  organisms: ["atoms", "molecules", "organisms"],
};

const files = [...new Glob("{atoms,molecules,organisms}/**/*").scanSync(SOURCE)].toSorted();

/** Every component of ours that a file imports, as "level/Name". */
async function importedComponents(file: string): Promise<string[]> {
  const text = await Bun.file(`${SOURCE}${file}`).text();
  const paths = [...text.matchAll(/(?:from|import) "([^"]+)"/g)].map((match) => match[1] ?? "");
  const folder = file.slice(0, file.lastIndexOf("/"));
  return paths
    .map((path) =>
      path.startsWith("@transit/brand/")
        ? path.replace("@transit/brand/", "").replace(".astro", "")
        : new URL(path, `file:///${folder}/`).pathname.slice(1),
    )
    .map((path) => path.split("/").slice(0, 2).join("/"))
    .filter((path) => /^(atoms|molecules|organisms)\//.test(path) && path !== folder);
}

test("levels hold only folders: one for each component, named after it", () => {
  const folders = [...new Set(files.map((file) => file.split("/").slice(0, 2).join("/")))];
  expect(files.filter((file) => file.split("/").length !== 3)).toEqual([]);
  expect(
    folders.filter((folder) => !files.includes(`${folder}/${folder.split("/")[1]}.astro`)),
  ).toEqual([]);
});

test.each(files)("levels let %s use only what is below it", async (file) => {
  const allowed = MADE_OF[file.split("/")[0] ?? ""] ?? [];
  const imported = await importedComponents(file);
  expect(imported.filter((path) => !allowed.includes(path.split("/")[0] ?? ""))).toEqual([]);
});

test("levels never reach up to the website or the MCP server", async () => {
  const texts = await Promise.all(files.map(async (file) => await Bun.file(SOURCE + file).text()));
  expect(texts.filter((text) => /servers\/|@transit\/(?!brand)/.test(text))).toEqual([]);
});
