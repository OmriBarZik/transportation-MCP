/** A piece of a step: plain words, a link, or the name of something on another app's screen. */
export type StepPart = {
  text: string;
  /** An address makes it a link. */
  href?: string;
  /** What the website's script reports when someone follows the link. */
  count?: string;
  /** It is a name written in English: it stays on one line and reads left to right. */
  isName?: boolean;
};

export type GuideStep = {
  parts: readonly StepPart[];
  /** A text to copy in this step, and what a screen reader says for its button. */
  copy?: { text: string; says: string };
};

export type GuideApp = {
  /** Its place on the page, for a link to lead to. */
  id: string;
  name: string;
  steps: readonly GuideStep[];
  /** A few words under the steps, such as who is allowed to do this. */
  note?: string;
};

/** The words every app shares, in the reader's language. */
export type AppGuideWords = {
  /** Over the apps: "Which app?" */
  pick: string;
  /** What a screen reader calls the steps. */
  steps: string;
  /** What a copy button says. */
  copy: string;
  /** What is said when a text was copied, and when it wasn't. */
  done: string;
  failed: string;
  /** The last stop of every line: what to do once it works. */
  last: string;
};

export type AppGuideProps = { apps?: readonly GuideApp[]; words?: AppGuideWords };
