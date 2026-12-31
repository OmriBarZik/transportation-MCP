import type { ViewPage } from "./view-page.types.ts";

/** One frame of a picture: the language, the theme and how wide it is. */
export type FrameLook = { language: string; scheme: string; width: number };

export type LooksPageProps = { page: ViewPage; looks: readonly FrameLook[] };
