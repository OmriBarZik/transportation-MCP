/**
 * The `compile` options of Bun.build this build uses. The @types/bun in use
 * predates some of them (aot, trim, ...); Bun itself checks every name and
 * refuses one it doesn't know.
 */
export type CompileConfig = {
  outfile: string;
  aot: boolean;
  trim: boolean;
  disallowCodeGenerationFromStrings: boolean;
  functionSource: boolean;
};
