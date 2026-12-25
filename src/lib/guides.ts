/** Public pages for organisers who search for a job, not for Feztra by name. */
export type GuideBlock =
  | { kind: "text"; heading: string; body: string[] }
  | { kind: "list"; heading: string; intro?: string; items: string[] }
  | { kind: "table"; heading: string; intro?: string; columns: string[]; rows: string[][] };

export interface Guide {
  slug: string;
  /** Link text. */
  name: string;
  /** The page's title in search results. " | Feztra" is added. */
  title: string;
  heading: string;
  description: string;
  /** The first paragraph answers the search on its own. */
  answer: string;
  blocks: GuideBlock[];
  faq: Array<{ q: string; a: string }>;
  updated: string;
}

export const GUIDES: Guide[] = [
  {
    slug: "college-fest-organiser-kit",
    name: "College fest organiser kit",
    title: "College fest organiser kit: checklist and desk plan",
    heading: "College fest organiser kit",
    description:
      "A free kit for college fest organisers: an eight-week checklist, a desk plan for the day, and the list of what to keep for the report afterwards.",
    answer:
      "This is a working plan for a one or two day college fest: what to settle in each week before it, who sits at which desk on the day, and what to save for the report. Print it, or copy the parts you need.",
    blocks: [
      {
        kind: "table",
        heading: "The weeks before",
        columns: ["When", "Settle this"],
        rows: [
          ["8 weeks before", "Date, venue and budget approved in writing. One faculty coordinator and one student lead named."],
          ["6 weeks before", "List of events, with rules, squad size, entry fee and prizes for each. Judges invited."],
          ["5 weeks before", "Registration open. Posters with the registration QR code on every notice board."],
          ["3 weeks before", "Volunteers assigned to desks. Food count estimated from registrations so far."],
          ["2 weeks before", "Judging criteria and weights agreed with the judges, and shared with squads."],
          ["1 week before", "Certificate design approved, with logos and signatures. Fees checked against the bank statement."],
          ["1 day before", "Every volunteer scans a test pass on their own phone. Phones and power banks charged."],
        ],
      },
      {
        kind: "table",
        heading: "Desks on the day",
        intro: "Give each desk one job. A desk that does two jobs is where the queue forms.",
        columns: ["Desk", "Its job", "It needs"],
        rows: [
          ["Registration", "Walk-ins and wrong names", "The name list and a way to add a squad"],
          ["Gate", "Marks squads present", "A phone that can scan, with or without internet"],
          ["Food", "One meal for each person", "Its own count, separate from the gate"],
          ["Submissions", "Collects projects before the deadline", "The project list and a clock everyone can see"],
          ["Judges", "Score against the agreed criteria", "The criteria and the order of squads"],
          ["Certificates", "Prints or sends certificates", "Final results and the attendance list"],
        ],
      },
      {
        kind: "list",
        heading: "Keep these for the report",
        intro: "They take five minutes to save on the day and days to rebuild a month later.",
        items: [
          "The approval letter, the notice and the poster",
          "Registrations and attendance, with each student's college",
          "Results, with the names of the judges",
          "Photos with the date and place",
          "A sample certificate",
          "Income and expenses, with bills",
        ],
      },
      {
        kind: "text",
        heading: "Running this kit on Feztra",
        body: [
          "Feztra covers the registration page and poster, the gate and food counts, the desk logins, judging, certificates and the event report. Approvals, budget and food orders stay with you.",
        ],
      },
    ],
    faq: [
      {
        q: "How early should a college fest be planned?",
        a: "Eight weeks is workable for a one or two day fest. Allow more if you need outside sponsors or a well-known guest, because both depend on other people's calendars.",
      },
      {
        q: "How many volunteers does the gate need?",
        a: "Time ten test scans the day before. Divide the number of squads you expect in the busiest half hour by the number one volunteer can scan in that time.",
      },
    ],
    updated: "2026-12-25",
  },
  {
    slug: "college-fest-management-software",
    name: "College fest management software",
    title: "College fest management software",
    heading: "College fest management software",
    description:
      "What fest management software should do for a college, and how Feztra handles registration, QR passes, check-in, judging, certificates and the NAAC report.",
    answer:
      "College fest management software keeps one record of every student, from registration to certificate. Feztra does this for fests, symposiums and hackathons: a student registers once, and the gate, food desk, judges and certificates all use that same entry.",
    blocks: [
      {
        kind: "table",
        heading: "What it does at each stage",
        columns: ["Stage", "With separate tools", "With Feztra"],
        rows: [
          ["Registration", "A form for each event, merged by hand", "A page for each event, opened from its QR poster"],
          ["Entry fees", "Screenshots of payments in a chat group", "UPI payment on the event page, checked by the organiser"],
          ["Gate", "A printed list and a pen", "One scan marks the whole squad present"],
          ["Food and kits", "Paper coupons", "The same pass, counted once at each desk"],
          ["Judging", "A spreadsheet for each judge", "Judges score on their phones and marks are balanced"],
          ["Certificates", "Mail merge", "One design, filled in for everyone who took part"],
          ["Report", "Rebuilt from memory", "Filled in from the event, ready to edit"],
        ],
      },
      {
        kind: "list",
        heading: "Ask this before you choose any software",
        items: [
          "Does scanning work when the campus Wi-Fi does not?",
          "Can a volunteer get a login that opens only their desk?",
          "Do entry fees reach the college directly?",
          "Can someone outside the college check that a certificate is real?",
          "Can you take your data out afterwards?",
        ],
      },
      {
        kind: "text",
        heading: "Where Feztra does not fit",
        body: [
          "Feztra is not a public listing of events. Students reach your event through your poster or link, so the crowd has to come from your own publicity. It also does not sell seats for concerts or handle stage and sound vendors.",
        ],
      },
    ],
    faq: [
      {
        q: "Can one college run several events in the same fest?",
        a: "Yes. Each event has its own registration page, rules and fee. A student who scans your poster sees your college's events, and not those of other organisers.",
      },
      {
        q: "Do students need to install an app?",
        a: "No. The pass opens in the phone's browser. Students who want it on their home screen can add it from there.",
      },
    ],
    updated: "2026-12-25",
  },
  {
    slug: "hackathon-management-software",
    name: "Hackathon management and judging",
    title: "Hackathon management and judging software for colleges",
    heading: "Run and judge a college hackathon",
    description:
      "How to run a college hackathon from squad registration to results, and how to rank squads fairly when some judges are stricter than others.",
    answer:
      "A hackathon needs four things to run together: squads, submissions, mentor help and judging. Feztra keeps them in one place and compares each judge's marks with that judge's own range, so a strict panel does not sink a good project.",
    blocks: [
      {
        kind: "text",
        heading: "Why adding up marks is unfair",
        body: [
          "Suppose one judge gives between 4 and 7, and another gives between 7 and 9. A squad with a 7 from the first judge is that judge's best. A squad with an 8 from the second is only average. Added up as they are, the average squad wins.",
          "The fix is to place each mark inside its own judge's range first, and rank after that.",
        ],
      },
      {
        kind: "table",
        heading: "The same marks, before and after",
        intro: "A simplified example with made-up squads. Here the judge's lowest mark becomes 0 and the highest becomes 100.",
        columns: ["Squad", "Judge", "Mark given", "In the judge's range"],
        rows: [
          ["Team Kaveri", "Strict, gives 4 to 7", "7", "100"],
          ["Null Pointers", "Strict, gives 4 to 7", "5.5", "50"],
          ["Team Vaigai", "Generous, gives 7 to 9", "8", "50"],
        ],
      },
      {
        kind: "list",
        heading: "What squads and judges get",
        items: [
          "Squads register together and share one QR pass",
          "Project links and files are handed in from the student page, by phase",
          "Squads ask for a mentor and say where they are sitting",
          "Judges score on their phones, against criteria and weights you set",
          "Squads see results only after you publish them",
        ],
      },
    ],
    faq: [
      {
        q: "How many judges should score each project?",
        a: "At least two, and three if you can. Give every judge several squads, because a judge's range cannot be worked out from one mark.",
      },
      {
        q: "Can we set our own judging criteria?",
        a: "Yes. You name the criteria and give each one a weight. The weights add up to 100 percent.",
      },
    ],
    updated: "2026-12-25",
  },
  {
    slug: "qr-code-check-in",
    name: "QR code check-in for college events",
    title: "QR code check-in for college events, online or offline",
    heading: "QR code check-in for college events",
    description:
      "How to take attendance at a college event with QR passes and ordinary phones, including what happens when the Wi-Fi fails or a pass is scanned twice.",
    answer:
      "Each registered squad gets a QR pass on their phone, and a volunteer scans it with their own phone at the gate. No scanner hardware is needed. With Feztra one scan marks the whole squad present, and scanning continues when the internet drops.",
    blocks: [
      {
        kind: "table",
        heading: "When something goes wrong",
        columns: ["What happens", "What the desk does"],
        rows: [
          ["The internet drops", "Keep scanning. Scans wait on the phone and are sent when the connection returns."],
          ["A pass is scanned twice", "Nothing. It counts once at each desk."],
          ["One member is late", "Take that member off the present list with a tap, and add them when they arrive."],
          ["Someone did not register", "Add them as a walk-in at the registration desk."],
          ["A student's phone is dead", "Find the squad by name in the list."],
        ],
      },
      {
        kind: "list",
        heading: "Set up a desk in the morning",
        items: [
          "Give each volunteer a login that opens only scanning",
          "Open the scanner once while the internet works, so the squad list is saved on the phone",
          "Allow the camera when the phone asks",
          "Scan one real pass before the crowd arrives",
          "Keep a power bank at the desk",
        ],
      },
      {
        kind: "text",
        heading: "One pass, several desks",
        body: [
          "Gate, lunch and swag kit each keep their own count. A squad that skipped lunch is still present, and a second scan at the kit desk is not counted again.",
        ],
      },
    ],
    faq: [
      {
        q: "Do we need a barcode scanner?",
        a: "No. Any recent phone with a camera and a browser works.",
      },
      {
        q: "Can the attendance list be used for the event report?",
        a: "Yes. Attendance and the colleges students came from go into the event report without typing them again.",
      },
    ],
    updated: "2026-12-25",
  },
  {
    slug: "event-certificate-generator",
    name: "Event certificates with QR verification",
    title: "Event certificate generator with QR verification",
    heading: "Certificates for everyone who took part",
    description:
      "How to make participation and winner certificates in bulk from one design, with a QR code that lets anyone check that a certificate is real.",
    answer:
      "Upload one design, place the name, squad and award fields on it, and Feztra fills in a certificate for every participant and winner. Each has its own number and QR code, which opens a public page showing whether it is genuine.",
    blocks: [
      {
        kind: "list",
        heading: "From design to certificate",
        items: [
          "Upload your artwork as a PNG or SVG, or start from a design in Feztra",
          "Place the name, squad and award on it",
          "Add the college logo and signatures",
          "Issue participation certificates, then winner certificates from the final results",
          "Download them as PNG, SVG or PDF, or email them",
        ],
      },
      {
        kind: "text",
        heading: "How the QR check works",
        body: [
          "The code on the certificate opens a page with the student's name, event, role and date. It never shows an email or phone number. If you withdraw a certificate, the page says so.",
          "These pages are kept out of search engines, so a student's name is seen only by someone who holds the certificate.",
        ],
      },
      {
        kind: "list",
        heading: "Check before you issue 300 of them",
        items: [
          "The longest name on your list fits on one line",
          "Names are spelled the way students typed them, not in capitals",
          "Signatures are approved by the people who own them",
          "The date is the event's date, not today's",
        ],
      },
    ],
    faq: [
      {
        q: "Can we use a certificate designed in Canva?",
        a: "Yes. Export it from Canva as a PNG or SVG without the names, then place the fields on it in Feztra.",
      },
      {
        q: "Can a certificate be cancelled after it is issued?",
        a: "Yes. The organiser can withdraw it, and its check page then shows that it is no longer valid.",
      },
    ],
    updated: "2026-12-25",
  },
  {
    slug: "naac-event-report",
    name: "NAAC event report for college fests",
    title: "NAAC event report for college fests and workshops",
    heading: "The NAAC report for a college event",
    description:
      "What to collect for a NAAC event report after a college fest, hackathon or workshop, and how Feztra fills in the report from the event's own records.",
    answer:
      "An event report for NAAC needs the event's details, who attended, which colleges they came from, the outcome and the proof. Feztra fills these in from registrations, scans and results, laid out for criteria 3.3.2 and 5.3.3, and you edit it before printing.",
    blocks: [
      {
        kind: "table",
        heading: "What goes in, and where it comes from",
        columns: ["Part of the report", "Source in Feztra", "You add"],
        rows: [
          ["Event details", "The event page", "A short summary"],
          ["Participation and attendance", "Registrations and scans", "Nothing"],
          ["Participation by college", "The college each student entered", "Corrections to college names"],
          ["Results", "Final results from the judges", "Nothing"],
          ["Guest or resource person", "Not recorded", "Name and designation"],
          ["Photos", "Not recorded", "A reference to your geo-tagged photos"],
        ],
      },
      {
        kind: "text",
        heading: "Check the criterion number",
        body: [
          "NAAC's manuals differ for universities, autonomous colleges and affiliated colleges, and they are revised. Before you submit, ask your IQAC coordinator which metric the event belongs to in the manual your college follows.",
        ],
      },
      {
        kind: "list",
        heading: "Proof to file with it",
        items: [
          "The notice or circular, with its date",
          "The attendance list",
          "Photos with date and place",
          "A sample certificate",
          "The signature of the coordinator and the head of the institution",
        ],
      },
    ],
    faq: [
      {
        q: "Can the report be edited in Word?",
        a: "Yes. Download it for Word, or print it on A4 and save it as a PDF.",
      },
      {
        q: "Does Feztra submit the report to NAAC?",
        a: "No. It prepares the event report. Your college files it with its own submission.",
      },
    ],
    updated: "2026-12-25",
  },
];

export const findGuide = (slug: string) => GUIDES.find((g) => g.slug === slug);
