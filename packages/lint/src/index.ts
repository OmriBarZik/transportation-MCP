import { iconSetsItself } from "./icon-sets-itself.ts";
import { noClosurePerRow } from "./no-closure-per-row.ts";
import { noHiddenCapture } from "./no-hidden-capture.ts";
import { sayWhy } from "./say-why.ts";
import { useTokens } from "./use-tokens.ts";

/**
 * The project's own lint rules, as one plugin. `bunfig.toml` loads it once and
 * says where each rule is on, as `transit/<rule>`. A new rule gets a file of
 * its own here and a line in `rules`.
 */
export default {
  meta: { name: "transit" },
  rules: {
    "icon-sets-itself": iconSetsItself,
    "no-closure-per-row": noClosurePerRow,
    "no-hidden-capture": noHiddenCapture,
    "say-why": sayWhy,
    "use-tokens": useTokens,
  },
};
