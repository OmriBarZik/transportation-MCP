/** Files embedded in the executable. The `with { type }` of each import decides the form. */
declare module "*.woff2" {
  const path: string;
  export default path;
}
declare module "*.ico" {
  const path: string;
  export default path;
}
declare module "*.png" {
  const path: string;
  export default path;
}
declare module "*.client.js" {
  const text: string;
  export default text;
}
