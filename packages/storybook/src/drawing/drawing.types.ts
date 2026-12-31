import type { ComponentAnnotations, StoryAnnotations, WebRenderer } from "storybook/internal/types";
import type { Words } from "./words.types.ts";

/** An imported `.astro` file. */
type AstroComponent = (props: never) => unknown;

/** What the plugin draws: an Astro component, or an element a script made. */
type AstroRenderer = WebRenderer & {
  component: AstroComponent | string;
  storyResult: Element | Piece;
};

/** One of the four ways everything is seen. */
export type Look = { language: "he" | "en"; theme: "light" | "dark" };

/** What a story puts on the page: a text, a component, or several of them. */
export type Piece = string | PlacedComponent | readonly Piece[];

export type PlacedComponent = {
  component: AstroComponent;
  props: Readonly<Record<string, unknown>>;
  slots: Readonly<Record<string, Piece>>;
};

export type PlaceProps = {
  component: AstroComponent;
  props?: Readonly<Record<string, unknown>>;
  /** What goes inside it. */
  content?: Piece;
};

/** The story's settings, and the example words in the language it is drawn in. */
export type DrawProps<Args> = { args: Args; words: Words };

export type TryItProps<Args> = {
  /** The component's name: its blank is in the page (blanks/src/pages/blanks.astro). */
  blank: string;
  args: Args;
  argTypes?: AstroStory<Args>["argTypes"];
  /** The data its parts are filled with, as a view does it. */
  data: (props: DrawProps<Args>) => unknown;
};

export type AstroMeta = ComponentAnnotations<AstroRenderer>;
export type AstroStory<Args = object> = StoryAnnotations<AstroRenderer, Args>;
