import { expect, test } from "bun:test";
import { FALLBACK_FACES, FONT_FACES, assetHash, fontFaceCss, loadFonts } from "../src/index.ts";

const fonts = await loadFonts();

test("brand loads every font a rule names, each with the hash of its bytes", () => {
  expect([...fonts.keys()].toSorted()).toEqual(FONT_FACES.map((face) => face.file).toSorted());
  expect([...fonts.values()].filter((font) => font.hash !== assetHash(font.body))).toEqual([]);
});

test.each(["", "https://transit.example.org"])(
  "brand font rules point at /assets/<hash>/<file> on %p",
  (origin) => {
    const urls = [...fontFaceCss({ origin, fonts }).matchAll(/url\("([^"]+)"\)/g)].map(
      (match) => match[1],
    );
    expect(urls).toEqual(
      FONT_FACES.map((face) => `${origin}/assets/${fonts.get(face.file)?.hash}/${face.file}`),
    );
  },
);

test("brand gives every font a fallback for each script, from Arial and from Android's fonts", () => {
  const ours = FONT_FACES.flatMap(({ family, weight, range }) =>
    ["Arial", "Roboto"].map((from) => `${family.split(" ")[0]} ${from} ${weight} ${range}`),
  );
  const fallbacks = FALLBACK_FACES.map(
    ({ family, from, weight, range }) => `${family} ${from} ${weight} ${range}`,
  );
  expect(fallbacks.toSorted()).toEqual(ours.toSorted());
});

test("brand fallbacks are fonts of the device: they load nothing", () => {
  const rules = fontFaceCss({ origin: "", fonts }).split("@font-face").slice(1);
  const resized = rules.filter((rule) => rule.includes("size-adjust"));
  expect(resized).toHaveLength(FALLBACK_FACES.length);
  expect(resized.filter((rule) => rule.includes("url("))).toEqual([]);
});
