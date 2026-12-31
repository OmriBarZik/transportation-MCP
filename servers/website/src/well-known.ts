import { REPOSITORY } from "./addresses.ts";
import type { SecurityTxtProps } from "./well-known.types.ts";

/** How long security.txt stays valid: RFC 9116 asks for less than a year. */
const SECURITY_TXT_DAYS = 360;
const DAY_MS = 86_400_000;

/**
 * `/.well-known/security.txt` (RFC 9116): where to report a vulnerability.
 * Reports go to the repository's private vulnerability reporting on GitHub, so
 * no personal address is published. `Expires` counts from today, so the file
 * stays valid for as long as the site runs.
 */
export function renderSecurityTxt({ siteUrl, now }: SecurityTxtProps): string {
  const day = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  const expires = new Date(day + SECURITY_TXT_DAYS * DAY_MS).toISOString().replace(".000Z", "Z");
  return `Contact: ${REPOSITORY}/security/advisories/new
Expires: ${expires}
Preferred-Languages: he, en
Canonical: ${siteUrl}/.well-known/security.txt
Policy: ${REPOSITORY}/security/policy
`;
}

/**
 * `/.well-known/gpc.json` (the Global Privacy Control specification): says
 * that this site honours GPC. It does: with the signal on, nothing is counted.
 */
export function renderGpcJson(): string {
  return `${JSON.stringify({ gpc: true, lastUpdate: "2026-12-24" })}\n`;
}
