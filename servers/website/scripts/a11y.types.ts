/** One way a visitor may see a page. */
export type Visit = { path: string; width: number; scheme: "light" | "dark" };

export type CheckVisitProps = Visit & { origin: string };
