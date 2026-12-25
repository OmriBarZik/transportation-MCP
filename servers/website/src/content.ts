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
  jump: { add: "איך מוסיפים", ask: "מה לשאול", data: "מאיפה הנתונים" },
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
    title: "מדיניות פרטיות",
    lead: "הסבר קצר, במילים פשוטות, על מה שהאתר ושרת ה־MCP יודעים עליכם. בקיצור: כמעט כלום.",
    sections: [
      {
        title: "מה אין כאן",
        items: [
          "אין עוגיות, ושום דבר לא נשמר בדפדפן שלכם.",
          "אין פרסומות, אין חשבונות ואין הרשמה.",
          "אין סקריפטים, גופנים או כלי מדידה של אף אחד אחר: כל מה שהדף טוען מגיע מהאתר עצמו.",
        ],
      },
      {
        title: "מה האתר סופר",
        paragraphs: [
          "רק סכומים, לפי שפה: כמה פעמים נפתח דף הבית, באיזו אפליקציה בחרו, כמה פעמים העתיקו את הטקסט ואילו קישורים נפתחו. סופרים גם כמה בייטים נשלחו, לפי סוג הקובץ. לא שומרים כתובת IP, סוג מכשיר או כל מזהה אחר.",
          "הסכומים נשלחים ל־Grafana Cloud, ושם אנחנו רואים אותם בגרפים.",
          "לא רוצים להיספר? הפעילו בדפדפן Global Privacy Control או Do Not Track, ולא נספור כלום.",
          "בקשה מהאינטרנט לכתובת פנימית של השרתים נרשמת עם הנתיב שלה ומזהה הבקשה של Cloudflare בלבד, כדי לזהות ניסיונות פריצה.",
        ],
      },
      {
        title: "מה שרת ה־MCP יודע",
        paragraphs: [
          "השרת סופר כמה פעמים קראו לכל כלי, לפי שם הכלי בלבד: לא מי שאל ולא מה שאל.",
          "כדי לענות, השרת שואל שירותים חיצוניים על התחנה או הקו שבשאלה: curlbus, ‏Open Bus Stride ומשרד התחבורה. הם רואים את השרת שלנו, לא אתכם.",
          "ביומן השרת נרשמות אזהרות ושגיאות. שגיאה של שירות חיצוני יכולה להזכיר את התחנה או הקו שעליהם נשאל, אבל אף פעם לא את מי ששאל: כתובות IP לא נרשמות.",
          "השיחה עצמה מתנהלת באפליקציה שבחרתם, כמו Claude או ChatGPT, ומדיניות הפרטיות של האפליקציה חלה עליה.",
        ],
      },
      {
        title: "Cloudflare",
        paragraphs: [
          "התעבורה לאתר ולשרת עוברת דרך Cloudflare, שרואה כתובות IP כדי להעביר אותה, להגביל עומס ולחסום שימוש לרעה. על זה חלה מדיניות הפרטיות של Cloudflare.",
        ],
        links: [
          {
            href: "https://www.cloudflare.com/privacypolicy/",
            text: "מדיניות הפרטיות של Cloudflare",
          },
        ],
      },
      {
        title: "שאלות",
        paragraphs: [
          "יש שאלה או בקשה? פתחו issue ב־GitHub. על בעיית אבטחה אפשר לדווח בפרטיות, גם דרך GitHub.",
        ],
        links: [
          {
            href: "https://github.com/OmriBarZik/transportation-MCP/issues",
            text: "שאלה או בקשה ב־GitHub",
          },
          {
            href: "https://github.com/OmriBarZik/transportation-MCP/security/advisories/new",
            text: "דיווח פרטי על בעיית אבטחה",
          },
        ],
      },
    ],
    updated: "עדכון אחרון: 25 בדצמבר 2026",
    home: "לדף הראשי",
  },
  accessibility: {
    title: "הצהרת נגישות",
    lead: "Israel Transit הוא פרויקט עצמאי בקוד פתוח, לא חברה ולא גוף ציבורי. האתר נבנה לפי WCAG 2.2 ברמה AA, שכוללת גם את מה שדורש התקן הישראלי ת״י 5568 (‏WCAG 2.0 ברמה AA).",
    sections: [
      {
        title: "מה יש באתר",
        items: [
          "אפשר לעבור על הכול במקלדת, עם קישור דילוג לתוכן ומסגרת פוקוס גלויה.",
          "כל דף מסמן את השפה והכיוון שלו, ולכל אזור, קישור וכפתור יש שם שקורא מסך יכול להקריא.",
          "אפשר להגדיל עד 400% בלי גלילה הצידה.",
          "ניגודיות של 4.5:1 לפחות, במצב בהיר ובמצב כהה. האתר מתאים את עצמו גם למצב ניגודיות גבוהה של מערכת ההפעלה.",
          "הכול עובד גם בלי JavaScript.",
        ],
      },
      {
        title: "איך זה נבדק",
        paragraphs: [
          "כל שינוי נבדק אוטומטית לפני שהוא עולה לאוויר, בכלי axe-core: כללי WCAG 2.0, ‏2.1 ו־2.2 ברמות A ו־AA, ועוד כללים של עבודה טובה.",
          "הבדיקה עוברת על כל דף באתר, בעברית ובאנגלית: דף הבית, מדיניות הפרטיות, הצהרת הנגישות ודף 404. כל דף נבדק ברוחב של טלפון, טאבלט ומחשב, במצב בהיר ובמצב כהה.",
          "אותה בדיקה עוברת גם על לוח התחנה ומפת הקו שהשרת יכול להציג בתוך הצ׳אט, בעברית ובאנגלית, ברוחב של טלפון ושל צ׳אט רחב, במצב בהיר ובמצב כהה.",
          "בדיקות נוספות מוודאות שהכותרות לא מדלגות על רמה, שכל מזהה בדף ייחודי ושצבעי הטקסט עומדים בניגודיות.",
        ],
      },
      {
        title: "מה עוד פתוח",
        paragraphs: [
          "התשובות של שרת ה־MCP מוצגות בתוך אפליקציית הצ׳אט שבחרתם, והנגישות שלהן תלויה באפליקציה.",
          "בדיקה אוטומטית לא מחליפה שימוש אמיתי בקורא מסך, ולכן נשמח לשמוע מכם.",
        ],
      },
      {
        title: "פנייה",
        paragraphs: ["מצאתם משהו שלא נגיש לכם? ספרו לנו ב־GitHub, ונתקן."],
        links: [
          {
            href: "https://github.com/OmriBarZik/transportation-MCP/issues",
            text: "דיווח על בעיית נגישות ב־GitHub",
          },
        ],
      },
    ],
    updated: "עדכון אחרון: 25 בדצמבר 2026",
    home: "לדף הראשי",
  },
  footer: {
    text: "פרויקט עצמאי בקוד פתוח. לא שירות רשמי של משרד התחבורה.",
    code: "הקוד ב־GitHub",
    links: "על האתר",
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
  jump: { add: "Setup", ask: "What to ask", data: "Data sources" },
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
    title: "Privacy policy",
    lead: "A short, plain-language account of what this site and the MCP server know about you. In short: next to nothing.",
    sections: [
      {
        title: "What isn’t here",
        items: [
          "No cookies, and nothing is stored in your browser.",
          "No ads, no accounts and no sign-up.",
          "No scripts, fonts or measuring tools from anyone else: everything the page loads comes from this site.",
        ],
      },
      {
        title: "What the site counts",
        paragraphs: [
          "Totals only, by language: how often the home page was opened, which app was chosen, how often the text was copied and which links were followed. We also count how many bytes were sent, by kind of file. We don’t keep your IP address, your device type or any other identifier.",
          "The totals go to Grafana Cloud, where we see them as charts.",
          "Don’t want to be counted? Turn on Global Privacy Control or Do Not Track in your browser, and we count nothing.",
          "A request from the internet for one of the servers’ internal addresses is logged with its path and Cloudflare’s request id only, to spot break-in attempts.",
        ],
      },
      {
        title: "What the MCP server knows",
        paragraphs: [
          "The server counts how often each tool was called, by the tool’s name only: not who asked, and not what they asked.",
          "To answer, the server asks outside services about the stop or line in the question: curlbus, Open Bus Stride and the Ministry of Transport. They see our server, not you.",
          "The server’s log keeps warnings and errors. An outside service’s error can name the stop or line it was asked about, but never who asked: IP addresses aren’t logged.",
          "The conversation itself happens in the app you chose, such as Claude or ChatGPT, and that app’s privacy policy covers it.",
        ],
      },
      {
        title: "Cloudflare",
        paragraphs: [
          "Traffic to the site and the server passes through Cloudflare, which sees IP addresses in order to deliver it, limit load and block abuse. Cloudflare’s privacy policy covers that.",
        ],
        links: [
          {
            href: "https://www.cloudflare.com/privacypolicy/",
            text: "Cloudflare’s privacy policy",
          },
        ],
      },
      {
        title: "Questions",
        paragraphs: [
          "A question or a request? Open an issue on GitHub. A security problem can be reported privately, also on GitHub.",
        ],
        links: [
          {
            href: "https://github.com/OmriBarZik/transportation-MCP/issues",
            text: "Ask on GitHub",
          },
          {
            href: "https://github.com/OmriBarZik/transportation-MCP/security/advisories/new",
            text: "Report a security problem privately",
          },
        ],
      },
    ],
    updated: "Last updated: 25 December 2026",
    home: "Go to the home page",
  },
  accessibility: {
    title: "Accessibility statement",
    lead: "Israel Transit is an independent open source project, not a company or a public body. The site is built to WCAG 2.2 at level AA, which also covers what Israeli Standard 5568 asks for (WCAG 2.0 at level AA).",
    sections: [
      {
        title: "What the site offers",
        items: [
          "Everything works with a keyboard, with a skip link to the content and a visible focus ring.",
          "Every page states its language and direction, and every region, link and button has a name a screen reader can read out.",
          "You can zoom to 400% without scrolling sideways.",
          "Text has a contrast of at least 4.5:1, in light and dark mode. The site also adapts to your system’s high contrast mode.",
          "Everything works without JavaScript.",
        ],
      },
      {
        title: "How it’s checked",
        paragraphs: [
          "Every change is checked automatically before it goes live, with axe-core: the WCAG 2.0, 2.1 and 2.2 rules at levels A and AA, plus its good-practice rules.",
          "The check covers every page of the site, in Hebrew and English: the home page, the privacy policy, the accessibility statement and the 404 page. Each is checked at phone, tablet and desktop widths, in light and dark mode.",
          "The same check covers the stop board and line map the server can show inside the chat, in Hebrew and English, at phone and wide chat widths, in light and dark mode.",
          "More tests make sure headings never skip a level, every id on a page is unique and text colours meet the contrast ratio.",
        ],
      },
      {
        title: "What’s still open",
        paragraphs: [
          "The MCP server’s answers appear inside the chat app you chose, and their accessibility depends on that app.",
          "Automatic checks don’t replace real use with a screen reader, so we’d like to hear from you.",
        ],
      },
      {
        title: "Contact",
        paragraphs: [
          "Found something that isn’t accessible to you? Tell us on GitHub, and we’ll fix it.",
        ],
        links: [
          {
            href: "https://github.com/OmriBarZik/transportation-MCP/issues",
            text: "Report an accessibility problem on GitHub",
          },
        ],
      },
    ],
    updated: "Last updated: 25 December 2026",
    home: "Go to the home page",
  },
  footer: {
    text: "An independent open source project. Not an official Ministry of Transport service.",
    code: "Code on GitHub",
    links: "About this site",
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
