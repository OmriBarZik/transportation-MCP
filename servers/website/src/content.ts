import type { App } from "./interactions.types.ts";
import type { Content } from "./content.types.ts";

/** App names, the same in every language. */
export const APP_NAMES: Record<App, string> = {
  claude: "Claude",
  chatgpt: "ChatGPT",
  grok: "Grok",
  "grok-bot": "Grok Bot",
  muse: "Muse",
  "claude-code": "Claude Code",
  "grok-build": "Grok Build (Cursor)",
  vscode: "VS Code",
};

const CLAUDE_CONNECTORS = {
  href: "https://claude.ai/customize/connectors",
  name: "claude-connectors",
} as const;
const CHATGPT_PLUGINS = {
  href: "https://chatgpt.com/plugins",
  name: "chatgpt-plugins",
} as const;

const GROK_CONNECTORS = {
  href: "https://grok.com/connectors",
  name: "grok-connectors",
} as const;
const MUSE = { href: "https://muse.ai", name: "muse" } as const;

const HEBREW: Content = {
  direction: "rtl",
  other: { language: "en", name: "English", path: "/en" },
  title: "Israel Transit: תחבורה ציבורית בצ׳אט",
  description:
    "שרת MCP פתוח לתחבורה הציבורית בישראל: זמני אמת ולוחות זמנים של אוטובוסים, רכבות ורכבת קלה, בתוך הצ׳אט.",
  skip: "דילוג לתוכן",
  navigation: "ראשי",
  headline: "מתי האוטובוס? תשאלו בצ׳אט",
  lead: "שרת MCP פתוח לתחבורה הציבורית בישראל. מוסיפים אותו פעם אחת, והצ׳אט יודע מתי מגיע כל אוטובוס, רכבת ורכבת קלה.",
  start: "איך מוסיפים",
  add: {
    title: "איך מוסיפים",
    text: "צריך רק את הכתובת. בלי הרשמה ובלי סיסמה.",
    pick: "באיזו אפליקציה?",
    steps: "הוראות לכל אפליקציה",
    firstQuestion: "שואלים: „מתי 33 מגיע לרכבת הרצליה?”",
  },
  copy: {
    button: "העתקה",
    done: "הועתק",
    failed: "לא הועתק. הטקסט מסומן, אפשר להעתיק אותו ידנית.",
  },
  apps: {
    claude: {
      copies: "הכתובת בשביל Claude",
      steps: [
        { text: "פותחים את {מסך המחברים של Claude}", link: CLAUDE_CONNECTORS },
        { text: "לוחצים על Add ואז על Add custom connector" },
        { text: "נותנים שם, Israel Transit, ומדביקים את הכתובת", copy: true },
        { text: "ממשיכים עם Continue ומסיימים עם Add" },
      ],
      note: "בתוכנית החינמית אפשר להוסיף מחבר אחד כזה. בארגון, בעל החשבון הארגוני מוסיף אותו לכולם.",
    },
    chatgpt: {
      copies: "הכתובת בשביל ChatGPT",
      steps: [
        { text: "פותחים את {מסך התוספים של ChatGPT} בדפדפן", link: CHATGPT_PLUGINS },
        { text: "לוחצים על הפלוס ואז על Add custom MCP server" },
        { text: "נותנים שם, Israel Transit, ומדביקים את הכתובת", copy: true },
      ],
      note: "בחשבון של עבודה ייתכן שמנהל צריך לאשר.",
    },
    grok: {
      copies: "הכתובת בשביל Grok",
      steps: [
        { text: "פותחים את {מסך המחברים של Grok}", link: GROK_CONNECTORS },
        { text: "לוחצים על New Connector ובוחרים Custom" },
        { text: "נותנים שם, Israel Transit, ומדביקים את הכתובת", copy: true },
        { text: "לוחצים על Add Connector" },
      ],
      note: "עובד גם בתוכנית החינמית. בחשבון של עבודה, מנהל צריך להוסיף אותו.",
    },
    "grok-bot": {
      copies: "ההודעה בשביל Grok Bot",
      steps: [
        { text: "פותחים שיחה עם הבוט שלכם ב־Grok Bot" },
        { text: "שולחים לו את ההודעה הזאת", copy: true },
        { text: "בודקים שזאת אותה כתובת ולוחצים על Add it" },
      ],
      note: "Grok Bot דורש תוכנית בתשלום. השרת יהיה זמין לכל הבוטים בחשבון.",
    },
    muse: {
      copies: "ההודעה בשביל Muse",
      steps: [
        { text: "פותחים שיחה חדשה ב־{Muse}", link: MUSE },
        { text: "שולחים את ההודעה הזאת", copy: true },
        { text: "מאשרים כש־Muse מבקש" },
      ],
      note: "ב־Muse אין מסך להוספת שרתים: הוא בונה את המחבר בעצמו, וזה יכול לקחת כמה דקות. Meta לא בודקת מחברים כאלה.",
    },
    "claude-code": {
      copies: "הפקודה בשביל Claude Code",
      steps: [{ text: "מריצים את הפקודה בטרמינל", copy: true }, { text: "פותחים את Claude Code" }],
      note: "השרת יהיה זמין בכל הפרויקטים שלכם.",
    },
    "grok-build": {
      copies: "ההגדרות בשביל Grok Build",
      steps: [
        { text: "פותחים את הקובץ mcp.json שבתיקייה ~/.cursor" },
        { text: "מוסיפים את השרת ושומרים", copy: true },
      ],
      note: "זה השם החדש של Cursor. כבר יש שרתים בקובץ? מוסיפים רק את החלק של israel-transit.",
    },
    vscode: {
      copies: "הכתובת בשביל VS Code",
      steps: [
        { text: "פותחים את Command Palette ומריצים MCP: Add Server" },
        { text: "בוחרים HTTP ומדביקים את הכתובת", copy: true },
        { text: "נותנים שם: israel-transit" },
      ],
    },
  },
  ask: {
    title: "מה אפשר לשאול",
    questions: [
      {
        line: "33",
        mode: "bus",
        question: "מתי 33 מגיע לרכבת הרצליה?",
        answer: "זמן אמת לכל תחנה, עם האיחור מול הלוח כשהוא ידוע",
      },
      {
        line: "165",
        mode: "rail",
        question: "הרכבת של 12:46 מחיפה יוצאת בזמן?",
        answer: "זמני רכבות, ורציף כשהוא ידוע",
      },
      {
        line: "1",
        mode: "light_rail",
        question: "איפה הקו האדום עוצר בפתח תקווה?",
        answer: "כל התחנות של קו, לפי הסדר",
      },
      {
        line: "501",
        mode: "bus",
        question: "מתי ה־501 האחרון ביום חמישי?",
        answer: "לוח הזמנים המלא, כחודשיים קדימה",
      },
    ],
  },
  data: {
    title: "מאיפה הנתונים",
    sources: [
      {
        title: "זמן אמת",
        text: "כרגע דרך curlbus, פרויקט קוד פתוח שמעביר את נתוני SIRI של משרד התחבורה. חיבור ישיר ל־SIRI של המשרד: בעבודה.",
      },
      { title: "לוח הזמנים", text: "קובצי GTFS של משרד התחבורה, מתעדכנים בכל לילה." },
      {
        title: "מיקומי רכבים",
        text: "Open Bus Stride, מאגר פתוח של הסדנא לידע ציבורי.",
      },
    ],
  },
  privacy: {
    title: "פרטיות",
    paragraphs: [
      "האתר לא משתמש בעוגיות ולא שומר שום דבר בדפדפן שלכם.",
      "סופרים רק סכומים, לפי שפה: כמה פעמים נפתח הדף, באיזו אפליקציה בחרו, כמה פעמים העתיקו את הטקסט ואילו קישורים נפתחו. לא שומרים כתובת IP, סוג מכשיר או כל מזהה אחר. הסכומים נשלחים ל־Grafana Cloud.",
      "לא רוצים להיספר? הפעילו בדפדפן Global Privacy Control או Do Not Track, ולא נספור כלום.",
      "התעבורה לאתר עוברת דרך Cloudflare, שרואה כתובות IP כדי להעביר אותה.",
    ],
  },
  accessibility: {
    title: "נגישות",
    text: "האתר נבנה לפי WCAG 2.2 ברמה AA: אפשר להשתמש בו במקלדת, עם קורא מסך, בהגדלה ובלי JavaScript. נתקלתם בבעיה?",
    link: "ספרו לנו ב־GitHub",
  },
  footer: {
    text: "פרויקט עצמאי בקוד פתוח. לא שירות רשמי של משרד התחבורה.",
    code: "הקוד ב־GitHub",
  },
  board: {
    title: "סביב תחנת סבידור",
    area: "ברדיוס 500 מ׳",
    note: "דוגמה. פס מודפס: לפי הלוח. חור: זמן אמת.",
    line: "קו",
    now: "עכשיו",
    hour: "שעה",
    minutes: "דקות",
    minutesShort: "דק׳",
    live: "זמן אמת",
    scheduledFor: "לפי הלוח:",
    expectedAt: "צפוי:",
    dataAge: { aging: "הנתון מלפני 3 דק׳", old: "הנתון מלפני 9 דק׳" },
    rows: [
      {
        line: "1",
        mode: "light_rail",
        to: "תחנה מרכזית פתח תקווה",
        vehicle: "רכבת קלה, תבל",
      },
      { line: "501", mode: "bus", to: "ת. מרכזית תל אביב", vehicle: "אוטובוס, מטרופולין" },
      { line: "50", mode: "bus", to: "ת. רכבת סגולה, פתח תקווה", vehicle: "אוטובוס, דן" },
      { line: "759", mode: "rail", to: "ירושלים, יצחק נבון", vehicle: "רכבת ישראל" },
    ],
  },
  notFound: {
    title: "הדף לא נמצא",
    headline: "האוטובוס לא הגיע",
    text: "וגם הדף הזה לא קיים. קו 404 מופיע בלוח הזמנים, אבל אף אחד עוד לא ראה אותו.",
    link: "לדף הראשי",
    board: {
      title: "מחכים לקו 404",
      to: "הדף שחיפשתם",
      vehicle: "אוטובוס, לפי השמועות",
      never: "לא הגיע",
      note: "פס מודפס: לפי הלוח. חור: אוטובוס אמיתי. אין חורים.",
    },
  },
};

const ENGLISH: Content = {
  direction: "ltr",
  other: { language: "he", name: "עברית", path: "/" },
  title: "Israel Transit: public transport in your chat",
  description:
    "An open MCP server for public transport in Israel: live times and timetables for buses, trains and light rail, inside your chat.",
  skip: "Skip to content",
  navigation: "Main",
  headline: "When’s the bus? Ask your chat",
  lead: "An open MCP server for public transport in Israel. Add it once, and your chat knows when every bus, train and light rail arrives.",
  start: "How to add it",
  add: {
    title: "How to add it",
    text: "All you need is the address. No account, no password.",
    pick: "Which app do you use?",
    steps: "Steps for each app",
    firstQuestion: "Ask “When does the 33 reach Herzliya station?”",
  },
  copy: {
    button: "Copy",
    done: "Copied",
    failed: "Not copied. The text is selected, so you can copy it yourself.",
  },
  apps: {
    claude: {
      copies: "the address for Claude",
      steps: [
        { text: "Open {Connectors in Claude}", link: CLAUDE_CONNECTORS },
        { text: "Select Add, then Add custom connector" },
        { text: "Name it Israel Transit and paste the address", copy: true },
        { text: "Select Continue, then Add" },
      ],
      note: "The Free plan allows one custom connector. In an organization, an owner adds it for everyone.",
    },
    chatgpt: {
      copies: "the address for ChatGPT",
      steps: [
        { text: "Open {Plugins in ChatGPT} in your browser", link: CHATGPT_PLUGINS },
        { text: "Select the plus button, then Add custom MCP server" },
        { text: "Name it Israel Transit and paste the address", copy: true },
      ],
      note: "On a work account, an admin may need to allow it.",
    },
    grok: {
      copies: "the address for Grok",
      steps: [
        { text: "Open {Connectors in Grok}", link: GROK_CONNECTORS },
        { text: "Select New Connector, then Custom" },
        { text: "Name it Israel Transit and paste the address", copy: true },
        { text: "Select Add Connector" },
      ],
      note: "Works on the free plan too. On a work account, an admin has to add it.",
    },
    "grok-bot": {
      copies: "the message for Grok Bot",
      steps: [
        { text: "Open a chat with your bot in Grok Bot" },
        { text: "Send it this message", copy: true },
        { text: "Check that the address is the same, then select Add it" },
      ],
      note: "Grok Bot needs a paid plan. The server is then available to every bot in your account.",
    },
    muse: {
      copies: "the message for Muse",
      steps: [
        { text: "Open a new chat in {Muse}", link: MUSE },
        { text: "Send this message", copy: true },
        { text: "Approve when Muse asks" },
      ],
      note: "Muse has no screen for adding servers: it builds the connector itself, which can take a few minutes. Meta doesn’t review connectors like this.",
    },
    "claude-code": {
      copies: "the command for Claude Code",
      steps: [
        { text: "Run this command in your terminal", copy: true },
        { text: "Open Claude Code" },
      ],
      note: "The server is then available in all your projects.",
    },
    "grok-build": {
      copies: "the settings for Grok Build",
      steps: [
        { text: "Open the file mcp.json in the folder ~/.cursor" },
        { text: "Add the server and save", copy: true },
      ],
      note: "This is the new name of Cursor. Already have servers in the file? Add only the israel-transit part.",
    },
    vscode: {
      copies: "the address for VS Code",
      steps: [
        { text: "Open the Command Palette and run MCP: Add Server" },
        { text: "Choose HTTP and paste the address", copy: true },
        { text: "Name it israel-transit" },
      ],
    },
  },
  ask: {
    title: "What to ask",
    questions: [
      {
        line: "33",
        mode: "bus",
        question: "When does the 33 reach Herzliya station?",
        answer: "Live times at any stop, with the delay when it is known",
      },
      {
        line: "165",
        mode: "rail",
        question: "Is the 12:46 train from Haifa on time?",
        answer: "Train times, and the platform when it is known",
      },
      {
        line: "1",
        mode: "light_rail",
        question: "Where does the Red Line stop in Petah Tikva?",
        answer: "Every stop on a line, in order",
      },
      {
        line: "501",
        mode: "bus",
        question: "When is the last 501 on Thursday?",
        answer: "The full timetable, about two months ahead",
      },
    ],
  },
  data: {
    title: "Where the data comes from",
    sources: [
      {
        title: "Live times",
        text: "For now through curlbus, an open source project that relays the Ministry of Transport’s SIRI feed. A direct connection to the Ministry’s SIRI: working on it.",
      },
      {
        title: "The timetable",
        text: "The Ministry of Transport’s GTFS files, updated every night.",
      },
      { title: "Vehicle positions", text: "Open Bus Stride, an open archive by Hasadna." },
    ],
  },
  privacy: {
    title: "Privacy",
    paragraphs: [
      "This site uses no cookies and stores nothing in your browser.",
      "We count totals only, by language: how often the page was opened, which app was chosen, how often the text was copied and which links were followed. We don’t keep your IP address, your device type or any other identifier. The totals go to Grafana Cloud.",
      "Don’t want to be counted? Turn on Global Privacy Control or Do Not Track in your browser, and we count nothing.",
      "Traffic to this site passes through Cloudflare, which sees IP addresses in order to deliver it.",
    ],
  },
  accessibility: {
    title: "Accessibility",
    text: "This site is built to WCAG 2.2, level AA: it works with a keyboard, with a screen reader, zoomed in and without JavaScript. Found a problem?",
    link: "Tell us on GitHub",
  },
  footer: {
    text: "An independent open source project. Not an official Ministry of Transport service.",
    code: "Code on GitHub",
  },
  board: {
    title: "Around Savidor station",
    area: "Within 500 m",
    note: "Example. Printed mark: scheduled. Hole: live.",
    line: "Line",
    now: "now",
    hour: "1 hour",
    minutes: "minutes",
    minutesShort: "min",
    live: "live",
    scheduledFor: "Scheduled:",
    expectedAt: "expected:",
    dataAge: { aging: "Data from 3 min ago", old: "Data from 9 min ago" },
    rows: [
      {
        line: "1",
        mode: "light_rail",
        to: "Petah Tikva Central Station",
        vehicle: "Light rail, Tevel",
      },
      { line: "501", mode: "bus", to: "Tel Aviv Central Station", vehicle: "Bus, Metropoline" },
      { line: "50", mode: "bus", to: "Segula Railway Station, Petah Tikva", vehicle: "Bus, Dan" },
      {
        line: "759",
        mode: "rail",
        to: "Jerusalem, Yitzhak Navon",
        vehicle: "Train, Israel Railways",
      },
    ],
  },
  notFound: {
    title: "Page not found",
    headline: "The bus never came",
    text: "And this page doesn’t exist. Line 404 is in the timetable, but nobody has ever seen it.",
    link: "Go to the home page",
    board: {
      title: "Waiting for line 404",
      to: "The page you wanted",
      vehicle: "Bus, or so they say",
      never: "never came",
      note: "Printed mark: scheduled. Hole: a real bus. There are no holes.",
    },
  },
};

/** The page's words, by language. */
export const CONTENT = { he: HEBREW, en: ENGLISH };
