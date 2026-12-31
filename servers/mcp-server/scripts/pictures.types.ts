import type { ViewPage } from "./view-page.types.ts";

export type Look = { language: string; scheme: string };

export type LooksPageProps = {
  page: ViewPage;
  size: { width: number; looks: readonly Look[] };
};
