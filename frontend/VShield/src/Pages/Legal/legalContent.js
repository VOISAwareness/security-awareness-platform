// The text of the public pages linked from the site footer.
//
// Anyone can open these pages, including the people the platform's awareness
// exercises are meant for. So they describe the platform only in general
// terms (security awareness and training) and never how its exercises work:
// no mention of what is sent, when, or what is measured in detail. A test
// (LegalPage.test.jsx) fails if words that would give that away appear here.
//
// LEGAL_DRAFT shows a note that the wording is a draft; switch it off once
// Legal and Privacy have approved the text.

export const LEGAL_DRAFT = true;
export const LEGAL_UPDATED = "4 December 2026";
export const LEGAL_VERSION = "Draft 0.1";

// p: a paragraph; ul: a list
export const LEGAL_PAGES = {
  "code-of-conduct": {
    path: "/code-of-conduct",
    title: ["Code of", "Conduct"],
    summary:
      "How we expect everyone to use VOIS Shield: honestly, respectfully and in line with VOIS values.",
    sections: [
      {
        id: "purpose",
        title: "Purpose",
        body: [
          { p: "VOIS Shield helps everyone at VOIS build safe habits online. This Code of Conduct sets out how we expect people to behave when they use it, so that it stays useful, fair and trusted." },
          { p: "It applies alongside the VOIS Code of Conduct and every other VOIS policy. Where they differ, the VOIS-wide policy applies." },
        ],
      },
      {
        id: "use-responsibly",
        title: "Use the platform responsibly",
        body: [
          { ul: [
            "Sign in only with your own work account, and never share your access.",
            "Use the platform for its purpose: learning, training and keeping VOIS secure.",
            "Do not try to get around its security, reach information that is not meant for you, or interfere with how it works.",
            "Complete the training assigned to you within the time given.",
          ] },
        ],
      },
      {
        id: "respect",
        title: "Respect and confidentiality",
        body: [
          { p: "Treat colleagues with respect. Results and progress are personal: do not share other people's information, compare individuals publicly, or use the platform to embarrass anyone." },
          { p: "Keep platform content within VOIS. Do not copy, publish or forward training material or results outside the organisation." },
        ],
      },
      {
        id: "report",
        title: "Report what looks wrong",
        body: [
          { p: "If a message, link or request ever looks suspicious, do not act on it. Report it through the usual VOIS reporting channel. Reporting is always the right thing to do, and no one is blamed for raising a concern." },
          { p: "If you think the platform itself has a fault or a security problem, tell the AIDA team straight away." },
        ],
      },
      {
        id: "learning-culture",
        title: "A learning culture",
        body: [
          { p: "VOIS Shield is about learning, not catching people out. Mistakes are a normal part of learning, and the platform is designed to help, not to punish." },
          { p: "Deliberate misuse of the platform is different, and may be handled under VOIS disciplinary policies." },
        ],
      },
      {
        id: "contact",
        title: "Questions",
        body: [{ p: "If you are unsure whether something is allowed, ask the AIDA team before you act." }],
      },
    ],
  },

  policy: {
    path: "/policy",
    title: ["Security Awareness", "Policy"],
    summary:
      "Why VOIS runs a security awareness programme, who it covers and what it asks of each of us.",
    sections: [
      {
        id: "purpose",
        title: "Purpose",
        body: [
          { p: "People are an essential part of keeping information safe. This policy explains why VOIS runs a security awareness programme and what it expects from everyone taking part." },
        ],
      },
      {
        id: "scope",
        title: "Scope",
        body: [
          { p: "The policy covers every employee and contractor of VOIS, and anyone else given access to VOIS systems, in every location." },
        ],
      },
      {
        id: "programme",
        title: "The awareness programme",
        body: [
          { p: "The programme runs throughout the year and can take different forms, such as short courses, announcements and practical activities. Its aim is to help people recognise and respond to everyday security risks." },
          { ul: [
            "Activities are designed to be fair, proportionate and respectful.",
            "Progress is used to improve training and to understand awareness across teams.",
            "Taking part is part of working at VOIS, like other mandatory training.",
          ] },
        ],
      },
      {
        id: "responsibilities",
        title: "Your responsibilities",
        body: [
          { ul: [
            "Complete assigned training on time.",
            "Stay alert to unexpected messages, links, attachments and requests.",
            "Report anything suspicious through the official VOIS reporting channel.",
            "Never share passwords, codes or other secrets with anyone.",
          ] },
        ],
      },
      {
        id: "managers",
        title: "Managers and leaders",
        body: [
          { p: "Managers encourage their teams to complete training, lead by example, and use team-level results to support learning. They do not use individual results to single people out." },
        ],
      },
      {
        id: "review",
        title: "Review",
        body: [{ p: "This policy is reviewed at least once a year, and whenever the programme changes significantly." }],
      },
    ],
  },

  "privacy-policy": {
    path: "/privacy-policy",
    title: ["Privacy", "Policy"],
    summary:
      "What information VOIS Shield keeps about you, why, for how long, and the choices you have.",
    sections: [
      {
        id: "who-we-are",
        title: "Who we are",
        body: [
          { p: "VOIS Shield is the security awareness platform used across VOIS, built and run by the AIDA team. VOIS is responsible for the information the platform keeps about you." },
        ],
      },
      {
        id: "what-we-collect",
        title: "What we collect",
        body: [
          { ul: [
            "Your name, work email address, department and role, taken from the VOIS people directory.",
            "Your training progress, scores, points and badges.",
            "How you take part in awareness activities, so that training can be offered where it helps most.",
            "Basic technical details needed to sign you in and keep the platform secure, such as your browser type.",
          ] },
          { p: "We do not collect passwords or other secrets, and we do not use your information for advertising." },
        ],
      },
      {
        id: "how-we-use-it",
        title: "How we use it",
        body: [
          { ul: [
            "To give you the training that is right for you, and to track its completion.",
            "To show you your own progress and achievements.",
            "To understand awareness across teams and improve the programme. Reports for leaders are grouped wherever possible.",
            "To keep the platform secure and working properly.",
          ] },
          { p: "We use this information because VOIS has a legitimate interest in protecting its people, customers and information, and because security training is part of working at VOIS." },
        ],
      },
      {
        id: "sharing",
        title: "Who can see it",
        body: [
          { p: "Only authorised people who run the programme can see individual information. Managers see results for their teams, grouped wherever possible. We never sell your information." },
          { p: "The platform is hosted on secure cloud services that VOIS has approved, and they process information only on our instructions." },
        ],
      },
      {
        id: "retention",
        title: "How long we keep it",
        body: [
          { p: "We keep your information only for as long as it is needed for the programme, and then delete it or make it anonymous, in line with the VOIS retention schedule." },
        ],
      },
      {
        id: "your-rights",
        title: "Your rights",
        body: [
          { p: "Depending on where you work, you may have the right to see the information we hold about you, ask us to correct it, object to how it is used, or ask for it to be deleted. To use any of these rights, contact the VOIS privacy team or the AIDA team." },
        ],
      },
      {
        id: "contact",
        title: "Contact",
        body: [{ p: "For any question about this policy or your information, contact the AIDA team using the button below." }],
      },
    ],
  },

  "cookie-notice": {
    path: "/cookie-notice",
    title: ["Cookie", "Notice"],
    summary: "The small amount of information VOIS Shield stores in your browser, and why.",
    sections: [
      {
        id: "what-are-cookies",
        title: "What cookies are",
        body: [
          { p: "Cookies, and similar browser storage, are small pieces of information a website keeps in your browser so that it works properly and remembers your choices." },
        ],
      },
      {
        id: "what-we-use",
        title: "What we use",
        body: [
          { ul: [
            "Strictly necessary: keeping you signed in and protecting your session.",
            "Preferences: remembering choices such as light or dark mode.",
          ] },
          { p: "We do not use advertising cookies, and we do not track you across other websites." },
        ],
      },
      {
        id: "managing",
        title: "Managing cookies",
        body: [
          { p: "You can clear cookies and site data in your browser settings at any time. If you block strictly necessary storage, you may not be able to sign in." },
        ],
      },
      {
        id: "changes",
        title: "Changes",
        body: [{ p: "If we change how the platform uses cookies, we will update this notice and the date at the top of this page." }],
      },
    ],
  },

  terms: {
    path: "/terms",
    title: ["Terms and", "Conditions"],
    summary: "The terms for using VOIS Shield.",
    sections: [
      {
        id: "acceptance",
        title: "Using VOIS Shield",
        body: [
          { p: "By signing in to VOIS Shield you agree to these terms, the Code of Conduct and the Security Awareness Policy, together with the wider VOIS policies that apply to your work." },
        ],
      },
      {
        id: "who-may-use",
        title: "Who may use it",
        body: [
          { p: "VOIS Shield is for VOIS employees and other people VOIS has authorised. You sign in with your VOIS account, and you are responsible for activity under it." },
        ],
      },
      {
        id: "acceptable-use",
        title: "Acceptable use",
        body: [
          { ul: [
            "Use the platform only for its intended purpose.",
            "Do not attempt to break, overload or get around its security.",
            "Do not copy, change or share its content outside VOIS.",
          ] },
        ],
      },
      {
        id: "content",
        title: "Content and ownership",
        body: [
          { p: "The platform, its training and its content belong to VOIS or its licensors. You may use them only as part of your work at VOIS." },
        ],
      },
      {
        id: "availability",
        title: "Availability and changes",
        body: [
          { p: "We aim to keep VOIS Shield available and accurate, but it may sometimes be unavailable for maintenance. We may update the platform and these terms; the date at the top shows the latest version." },
        ],
      },
      {
        id: "contact",
        title: "Contact",
        body: [{ p: "For questions about these terms, contact the AIDA team." }],
      },
    ],
  },
};

export const LEGAL_ORDER = ["code-of-conduct", "policy", "privacy-policy", "cookie-notice", "terms"];

// The sitemap lists only the public pages: everything after sign-in depends
// on a person's role and is reached from the app's own menu.
export const SITEMAP = {
  path: "/sitemap",
  title: ["Site", "map"],
  tight: true, // "Sitemap", one word
  summary: "Every page you can open without signing in.",
};
