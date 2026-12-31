/** One picture: a page of the server that shows it, at one width. */
export type Picture = { file: string; path: string; width: number };

export type CheckPicturesProps = {
  /** The folder that holds `pictures/` (approved) and gets `changed/` (what differs). */
  root: URL;
  /** Shows the pages, on this computer. */
  origin: string;
  pictures: readonly Picture[];
  /** Runs in the page: waits until it is drawn, and answers with its height. */
  ready: string;
  /** Pixels in the picture for each one on the page. */
  scale: number;
};

/** What every picture of one check shares. */
export type CheckProps = CheckPicturesProps & { approved: URL; changed: URL; isUpdate: boolean };

export type TakeProps = { view: Bun.WebView; picture: Picture; check: CheckProps };

export type CompareProps = { view: Bun.WebView; approved: Uint8Array; taken: Uint8Array };

/** What a picture shows against the approved one. */
export type Verdict = {
  file: string;
  /** Empty when it looks the same. */
  problem: string;
};
