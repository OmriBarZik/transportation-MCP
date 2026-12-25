/** Font files embedded in the executable (`with { type: "file" }`: a path). */
declare module "*.woff2" {
  const path: string;
  export default path;
}
