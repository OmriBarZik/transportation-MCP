/** A stylesheet as text, by Vite. */
declare module "*.css?raw" {
  const text: string;
  export default text;
}

/** A component, which a story only passes on to the plugin. */
declare module "*.astro" {
  const component: (props: never) => unknown;
  export default component;
}

/** A drawing's address, by Vite. */
declare module "*.svg?url" {
  const address: string;
  export default address;
}
