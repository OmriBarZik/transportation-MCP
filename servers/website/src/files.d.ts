/** Files embedded in the executable. The `with { type }` of each import decides the form. */
declare module "*.ico" {
  const path: string;
  export default path;
}
declare module "*.png" {
  const path: string;
  export default path;
}
/** The files Astro builds (scripts/build-pages.ts), as text. */
declare module "*/dist/pages/assets/site.js" {
  const text: string;
  export default text;
}
declare module "*.html" {
  const text: string;
  export default text;
}
