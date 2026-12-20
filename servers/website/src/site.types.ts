/** A page of the site, in one language. */
export type PageLanguage = "he" | "en";

/** What a route answers: a body with its content type and how long caches may keep it. */
export type Asset = { body: string | Blob; contentType: string; maxAgeSeconds: number };
