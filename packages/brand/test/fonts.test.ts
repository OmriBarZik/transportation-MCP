import { expect, test } from "bun:test";
import { FONT_FACES, assetHash, fontFaceCss, loadFonts } from "../src/index.ts";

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
