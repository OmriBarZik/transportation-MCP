import { assetUrl } from "./assets.ts";
import { APP_NAMES, CONTENT } from "./content.ts";
import { APPS } from "./interactions.ts";
import { pagePath } from "./pages.ts";
import type { Content, PolicySection } from "./content.types.ts";
import type { App, Language } from "./interactions.types.ts";
import type {
  AppPanelProps,
  BoardRowProps,
  CopyTextProps,
  DocumentProps,
  RenderPageProps,
  RenderPolicyProps,
  RenderTopProps,
  SampleTimes,
  StepProps,
} from "./page.types.ts";

export const REPOSITORY = "https://github.com/OmriBarZik/transportation-MCP";
/** The sample board's clock starts at 17:00. */
const SAMPLE_HOUR = 17;
const SAMPLE_TIMES: SampleTimes[] = [
  { planned: [1, 7, 12, 18, 23, 29, 34, 40, 45, 51, 56], live: [1, 8, 13], freshness: "live" },
  { planned: [2, 17, 32, 47], live: [5, 17], freshness: "live" },
  { planned: [12, 27, 47], live: [15], freshness: "old" },
  { planned: [18], live: [22], freshness: "aging" },
];

/**
 * The fonts of the headline and the text under it. Without a preload the
 * browser finds them only after the stylesheet, and the text jumps when they
 * come. Only two: each one more delays the first paint on a slow connection.
 */
const FIRST_FONTS: Record<Language, string[]> = {
  he: ["karantina-hebrew-700.woff2", "miriam-hebrew-400.woff2"],
  en: ["karantina-latin-700.woff2", "miriam-latin-400.woff2"],
};

/** Text made safe to place in HTML, in an element or a quoted attribute. */
function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** A minute of the sample hour as a clock time. */
function clock(minute: number): string {
  return `${SAMPLE_HOUR}:${String(minute).padStart(2, "0")}`;
}

/** What people copy for an app: a message, a command, a settings file or the address itself. */
export function copyText({ app, mcpUrl }: CopyTextProps): string {
  if (app === "claude-code") {
    return `claude mcp add --scope user --transport http israel-transit ${mcpUrl}`;
  }
  if (app === "grok-bot") {
    // "custom MCP server" keeps the bot from looking for a plugin of that name.
    return `Add a custom MCP server called israel-transit at ${mcpUrl}`;
  }
  if (app === "muse") {
    return `Create a custom connector to Israel Transit. It is a hosted MCP server over streamable HTTP at ${mcpUrl} and needs no sign-in. Test it, and save it so you can use it in every conversation.`;
  }
  if (app === "grok-build") {
    return JSON.stringify({ mcpServers: { "israel-transit": { url: mcpUrl } } }, null, 2);
  }
  return mcpUrl;
}

/** The marks of a strip: a class at each minute. Positions are classes, as the policy allows no inline style. */
function marks(times: SampleTimes): string {
  const quarters = [15, 30, 45].map((minute) => `<i class="quarter m${minute}"></i>`);
  const printed = times.planned.map((minute) => `<i class="printed m${minute}"></i>`);
  const holes = times.live.map((minute) => `<i class="hole m${minute}"></i>`);
  return [...quarters, ...printed, ...holes].join("");
}

/**
 * One row of the sample board. The strip is a picture of what the words
 * already say, so it is hidden from screen readers; what the picture and the
 * crossed-out time show by looks alone is said in `sr` text.
 */
function boardRow({ row, times, board }: BoardRowProps): string {
  const next = times.live[0] ?? 0;
  const planned = times.planned[0] ?? next;
  const { freshness } = times;
  const late =
    planned === next
      ? ""
      : `<span class="sr">${board.scheduledFor} </span><s>${clock(planned)}</s> <span class="sr">${board.expectedAt} </span>`;
  const age =
    freshness === "live" ? "" : `<span class="${freshness}">${board.dataAge[freshness]}</span>`;
  return `<li class="row ${row.mode}">
<p class="stub"><span class="sr">${board.line} </span>${row.line}</p>
<p class="to"><strong>${row.to}</strong> <span>${row.vehicle}</span> ${age}</p>
<p class="time ${freshness}"><b>${next}</b> <span class="unit" aria-hidden="true">${board.minutesShort}</span><span class="sr">${board.minutes}. </span> <span class="clock">${late}<time>${clock(next)}</time></span> ${freshness === "live" ? `<span>${board.live}</span>` : ""}</p>
<div class="strip" aria-hidden="true">${marks(times)}</div>
</li>`;
}

/** The sample board: what leaves around a station in the next hour. */
function renderBoard(board: Content["board"]): string {
  const rows = board.rows.map((row, index) =>
    boardRow({
      row,
      times: SAMPLE_TIMES[index] ?? { planned: [], live: [], freshness: "live" },
      board,
    }),
  );
  return `<figure class="board">
<div class="board-head"><h2>${board.title}</h2><p>${board.area}</p></div>
<div class="scale" aria-hidden="true"><span>${board.now}</span><span class="m15">15</span><span class="m30">30</span><span class="m45">45</span><span>${board.hour}</span></div>
<ol role="list">${rows.join("")}</ol>
<figcaption>${board.note}</figcaption>
</figure>`;
}

/** Names of buttons in other apps, and a path, stay on one line, read left to right. */
function keepNamesWhole(text: string): string {
  return text.replaceAll(
    /Add custom connector|Add custom MCP server|New Connector|Add Connector|Add it|MCP: Add Server|~\/\.cursor/g,
    (name) => `<bdi dir="ltr" lang="en">${name}</bdi>`,
  );
}

/** One step of adding the server, with its link or its text to copy. */
function renderStep({ step, app, mcpUrl, content }: StepProps): string {
  const { link } = step;
  const text = link
    ? step.text.replace(
        /\{(.+)\}/,
        (_match, label: string) =>
          `<a href="${link.href}" data-count="link/${link.name}">${label}</a>`,
      )
    : keepNamesWhole(step.text);
  const copy = step.copy
    ? `<div class="copy"><pre dir="ltr" id="text-${app}">${escapeHtml(copyText({ app, mcpUrl }))}</pre>
<button type="button" hidden data-copy="${app}" aria-label="${content.copy.button}: ${content.apps[app].copies}">${content.copy.button}</button></div>`
    : "";
  return `<li><div><p>${text}</p>${copy}</div></li>`;
}

/** How to add the server in one app, drawn as a line whose last stop is the first question. */
function appPanel({ app, mcpUrl, content }: AppPanelProps): string {
  const guide = content.apps[app];
  const steps = guide.steps.map((step) => renderStep({ step, app, mcpUrl, content }));
  return `<section class="panel" id="${app}">
<h3 tabindex="-1">${APP_NAMES[app]}</h3>
<ol class="line" role="list">${steps.join("")}<li class="here"><p>${content.add.firstQuestion}</p></li></ol>
${guide.note ? `<p class="note">${guide.note}</p>` : ""}
</section>`;
}

/** Tags that load a page's first fonts early. Fonts need `crossorigin` even from the same site. */
function preloadFonts(language: Language): string {
  return FIRST_FONTS[language]
    .map(
      (name) =>
        `<link rel="preload" href="${assetUrl(name)}" as="font" type="font/woff2" crossorigin>`,
    )
    .join("\n");
}

/** The other language of a page. */
function otherLanguage(language: Language): Language {
  return language === "he" ? "en" : "he";
}

/**
 * The skip link and the header every page shares: the name and the link to
 * this page in the other language (`otherPath`). Only the home page lists its
 * sections there; every other page has just the language.
 */
function renderTop({ content, otherPath, sections }: RenderTopProps): string {
  const { add, ask, data, other } = content;
  const nav = sections
    ? `<nav aria-label="${content.navigation}"><ul role="list">
<li><a href="#add">${add.title}</a></li>
<li><a href="#ask">${ask.title}</a></li>
<li><a href="#data">${data.title}</a></li>
</ul></nav>
`
    : "";
  return `<a class="skip" href="#main">${content.skip}</a>
<header class="top">
<p class="name"><bdi lang="en">Israel Transit</bdi></p>
${nav}<a class="other" href="${otherPath}" lang="${other.language}" hreflang="${other.language}">${other.name}</a>
</header>`;
}

/** The footer every page shares: what the project is, and the privacy, accessibility and code links. */
function renderFooter(language: Language): string {
  const { footer, privacy, accessibility } = CONTENT[language];
  return `<footer><p>${footer.text}</p>
<nav aria-label="${footer.links}"><ul role="list">
<li><a href="${pagePath({ language, kind: "privacy" })}">${privacy.title}</a></li>
<li><a href="${pagePath({ language, kind: "accessibility" })}">${accessibility.title}</a></li>
<li><a href="${REPOSITORY}" data-count="link/github">${footer.code}</a></li>
</ul></nav></footer>`;
}

/** A whole HTML document. */
function renderDocument({ language, title, head = "", body }: DocumentProps): string {
  return `<!doctype html>
<html lang="${language}" dir="${CONTENT[language].direction}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="color-scheme" content="light dark">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/svg+xml" sizes="any" href="${assetUrl("icon.svg")}">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="${assetUrl("site.css")}">
${preloadFonts(language)}
${head}
</head>
<body>
${body}
</body>
</html>
`;
}

/** The page in one language. Everything is in the HTML; the script only adds comfort. */
export function renderPage({ language, mcpUrl }: RenderPageProps): string {
  const content = CONTENT[language];
  const { add, ask, data, other } = content;
  const panels = APPS.map((app: App) => appPanel({ app, mcpUrl, content }));
  const head = `<meta name="description" content="${content.description}">
<link rel="alternate" hreflang="${other.language}" href="${other.path}">
<script src="${assetUrl("site.js")}" defer></script>`;
  const body = `${renderTop({ content, otherPath: other.path, sections: true })}
<main>
<div class="card">
<div class="say"><h1 id="main" tabindex="-1">${content.headline}</h1><p>${content.lead}</p><a class="go" href="#add" data-count="start/add">${content.start}</a></div>
<div class="tear">${renderBoard(content.board)}</div>
</div>
<section class="section" id="add">
<div><h2>${add.title}</h2><p>${add.text}</p></div>
<div>
<nav class="apps-nav" aria-labelledby="pick"><p id="pick">${add.pick}</p>
<ul class="apps" role="list">${APPS.map((app: App) => `<li><a href="#${app}">${APP_NAMES[app]}</a></li>`).join("")}</ul></nav>
<div class="panels" role="region" aria-label="${add.steps}" tabindex="0">${panels.join("")}</div>
<p class="sr" role="status" data-done="${content.copy.done}" data-failed="${content.copy.failed}"></p>
</div>
</section>
<section class="section" id="ask">
<h2>${ask.title}</h2>
<ul class="questions" role="list">${ask.questions
    .map(
      (item) =>
        `<li class="${item.mode}"><span class="stub" aria-hidden="true">${item.line}</span><p><strong>${item.question}</strong> <span>${item.answer}</span></p></li>`,
    )
    .join("")}</ul>
</section>
<section class="section" id="data">
<h2>${data.title}</h2>
<div class="columns">${data.sources.map((source) => `<div><h3>${source.title}</h3><p>${source.text}</p></div>`).join("")}</div>
</section>
</main>
${renderFooter(language)}`;
  return renderDocument({ language, title: content.title, head, body });
}

/** When line 404 should have come. Its strip has no holes: a hole is a real vehicle. */
const NEVER_CAME: SampleTimes = {
  planned: [2, 12, 22, 32, 42, 52],
  live: [],
  freshness: "live",
};

/** The board of the stop where the bus never came: every time on it is crossed out. */
function renderEmptyBoard(content: Content): string {
  const { board, notFound } = content;
  const missed = NEVER_CAME.planned
    .slice(0, 2)
    .map((minute) => `<s>${clock(minute)}</s>`)
    .join(" ");
  return `<figure class="board">
<div class="board-head"><h2>${notFound.board.title}</h2></div>
<div class="row bus">
<p class="stub"><span class="sr">${board.line} </span>404</p>
<p class="to"><strong>${notFound.board.to}</strong> <span>${notFound.board.vehicle}</span></p>
<p class="time"><span class="sr">${board.scheduledFor} </span><span>${missed}</span> <span><strong>${notFound.board.never}</strong></span></p>
<div class="strip" aria-hidden="true">${marks(NEVER_CAME)}</div>
</div>
<figcaption>${notFound.board.note}</figcaption>
</figure>`;
}

/**
 * The page for an address that doesn't exist, in one language: a stop where
 * the bus never came. Its header has only the other language's home page; the
 * button leads home. The drawing only repeats the words, so its alt is empty.
 */
export function renderNotFound(language: Language): string {
  const content = CONTENT[language];
  const home = pagePath({ language, kind: "home" });
  const otherPath = pagePath({ language: otherLanguage(language), kind: "home" });
  const body = `${renderTop({ content, otherPath, sections: false })}
<main>
<div class="card">
<div class="say"><h1 id="main" tabindex="-1">${content.notFound.headline}</h1><p>${content.notFound.text}</p><a class="go" href="${home}">${content.notFound.link}</a></div>
<div class="tear"><img class="stop" src="${assetUrl("bus-stop.svg")}" alt="" width="420" height="236">${renderEmptyBoard(content)}</div>
</div>
</main>
${renderFooter(language)}`;
  return renderDocument({ language, title: content.notFound.title, body });
}

/** One part of a policy page: its heading, then its paragraphs, list and links. */
function renderPolicySection(section: PolicySection): string {
  const paragraphs = (section.paragraphs ?? []).map((text) => `<p>${text}</p>`).join("");
  const items = section.items?.length
    ? `<ul class="points" role="list">${section.items.map((item) => `<li>${item}</li>`).join("")}</ul>`
    : "";
  const links = section.links?.length
    ? `<ul class="links" role="list">${section.links.map((link) => `<li><a href="${link.href}">${link.text}</a></li>`).join("")}</ul>`
    : "";
  return `<section class="section"><h2>${section.title}</h2><div class="prose">${paragraphs}${items}${links}</div></section>`;
}

/**
 * The privacy policy or the accessibility statement, in one language. Like the
 * 404 page, its header has only the language link: here, to the same page in
 * the other language.
 */
export function renderPolicy({ language, kind }: RenderPolicyProps): string {
  const content = CONTENT[language];
  const policy = content[kind];
  const otherPath = pagePath({ language: otherLanguage(language), kind });
  const head = `<meta name="description" content="${policy.lead}">
<link rel="alternate" hreflang="${content.other.language}" href="${otherPath}">`;
  const body = `${renderTop({ content, otherPath, sections: false })}
<main class="policy">
<div class="card">
<div class="say"><h1 id="main" tabindex="-1">${policy.title}</h1><p>${policy.lead}</p><p class="updated">${policy.updated}</p><a class="go" href="${pagePath({ language, kind: "home" })}">${policy.home}</a></div>
</div>
${policy.sections.map(renderPolicySection).join("\n")}
</main>
${renderFooter(language)}`;
  return renderDocument({ language, title: `${policy.title} · Israel Transit`, head, body });
}
