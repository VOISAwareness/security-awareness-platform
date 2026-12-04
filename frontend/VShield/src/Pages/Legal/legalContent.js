// The text of the public pages linked from the site footer.
//
// Anyone can open these pages, including the people the platform's awareness
// exercises are meant for. So they describe the platform only in general
// terms (security awareness and training) and never how its exercises work:
// no mention of what is sent, when, or what is measured in detail. A test
// (LegalPage.test.jsx) fails if words that would give that away appear here.
//
// Body blocks: { p } a paragraph, { ul } a list, { h3 } a sub-heading,
// { table: { head, rows } } a table.

export const LEGAL_EFFECTIVE = "4 December 2026";
export const LEGAL_OWNER = "AIDA team, VOIS";

export const LEGAL_PAGES = {
  "code-of-conduct": {
    path: "/code-of-conduct",
    title: ["Code of", "Conduct"],
    summary:
      "The standards of behaviour expected of everyone who uses VOIS Shield, in line with the VOIS Code of Conduct.",
    keyPoints: [
      "Use VOIS Shield only for its intended purpose, with your own account.",
      "Treat colleagues, their information and their results with respect.",
      "Report anything suspicious through the official VOIS channel.",
      "The platform exists to help people learn, not to catch them out.",
    ],
    sections: [
      {
        id: "purpose",
        title: "Purpose and scope",
        body: [
          { p: "VOIS Shield supports VOIS in building a strong, everyday security culture. This Code of Conduct sets out the standards of behaviour expected of every person who uses the platform, so that it remains fair, effective and trusted." },
          { p: "It applies to all employees, contractors and other authorised users of VOIS Shield. It supplements, and does not replace, the VOIS Code of Conduct and other applicable VOIS policies. Where there is any inconsistency, the VOIS-wide policy prevails." },
        ],
      },
      {
        id: "principles",
        title: "Our principles",
        body: [
          { ul: [
            "Integrity: we act honestly and use the platform as intended.",
            "Respect: we treat colleagues and their information with care.",
            "Responsibility: we each play our part in protecting VOIS, its people and its customers.",
            "Learning: we see mistakes as opportunities to improve, for ourselves and for others.",
          ] },
        ],
      },
      {
        id: "acceptable-use",
        title: "Acceptable use",
        body: [
          { p: "When using VOIS Shield, you must:" },
          { ul: [
            "sign in only with your own VOIS account and never share your access;",
            "complete the training assigned to you within the required timeframe;",
            "use the platform only for learning, training and protecting VOIS.",
          ] },
          { p: "You must not:" },
          { ul: [
            "attempt to bypass security controls, access information not intended for you, or disrupt the service;",
            "copy, publish or distribute platform content or results outside VOIS;",
            "use the platform, or information obtained from it, to embarrass, discriminate against or harass anyone.",
          ] },
        ],
      },
      {
        id: "confidentiality",
        title: "Confidentiality and personal information",
        body: [
          { p: "Individual progress and results are personal information. Access is limited to people who need it for their role, and information must be handled in line with the VOIS data protection policies. Results must never be shared publicly in a way that identifies an individual." },
        ],
      },
      {
        id: "speak-up",
        title: "Reporting concerns",
        body: [
          { p: "If a message, link, attachment or request appears suspicious, do not act on it. Report it promptly through the official VOIS reporting channel. Reporting is always the right decision, and no one will be criticised for raising a concern in good faith." },
          { p: "If you believe the platform itself has a fault or a security weakness, notify the AIDA team immediately and do not attempt to investigate it yourself." },
        ],
      },
      {
        id: "breaches",
        title: "Breaches of this Code",
        body: [
          { p: "Honest mistakes made while learning are not breaches of this Code. Deliberate misuse of the platform, or of information obtained from it, may be investigated and addressed under the applicable VOIS disciplinary procedures." },
        ],
      },
      {
        id: "contact",
        title: "Questions",
        body: [{ p: "If you are unsure whether an action is appropriate, seek guidance from the AIDA team before proceeding." }],
      },
    ],
  },

  policy: {
    path: "/policy",
    title: ["Security Awareness", "Policy"],
    summary:
      "The purpose, scope and requirements of the VOIS security awareness programme, and the responsibilities of everyone it covers.",
    keyPoints: [
      "Security awareness training is mandatory for everyone with access to VOIS systems.",
      "The programme runs throughout the year and takes several forms.",
      "Everyone is responsible for staying alert and reporting concerns.",
      "Results are used to improve training, not to single people out.",
    ],
    sections: [
      {
        id: "purpose",
        title: "Purpose",
        body: [
          { p: "People are central to keeping information safe. This policy establishes the VOIS security awareness programme, delivered through VOIS Shield, and sets out what is expected of everyone who takes part." },
        ],
      },
      {
        id: "scope",
        title: "Scope",
        body: [
          { p: "This policy applies to all VOIS employees and contractors, and to any other person granted access to VOIS systems, in every location in which VOIS operates." },
        ],
      },
      {
        id: "statement",
        title: "Policy statement",
        body: [
          { p: "VOIS is committed to equipping its people with the knowledge and habits needed to recognise and respond to security risks. To achieve this, VOIS operates a continuous awareness programme that is:" },
          { ul: [
            "fair, proportionate and respectful of the people taking part;",
            "delivered through a range of activities, including courses, communications and practical exercises;",
            "measured, so that training can be targeted where it helps most and improved over time.",
          ] },
        ],
      },
      {
        id: "responsibilities",
        title: "Roles and responsibilities",
        body: [
          { table: {
            head: ["Role", "Responsibilities"],
            rows: [
              ["Everyone", "Complete assigned training on time; stay alert to unexpected messages and requests; report concerns through the official channel; never share passwords or other secrets."],
              ["Managers", "Encourage and support completion within their teams; lead by example; use team-level insights to support learning, never to single out individuals."],
              ["AIDA team", "Operate VOIS Shield; design and maintain the programme's content; protect the information the platform holds."],
              ["Information Security", "Set the programme's priorities and review its effectiveness."],
            ],
          } },
        ],
      },
      {
        id: "training",
        title: "Training requirements",
        body: [
          { p: "Assigned training must be completed within the timeframe shown in VOIS Shield. New joiners complete foundation training during onboarding, and further training may be assigned throughout the year in response to new risks." },
        ],
      },
      {
        id: "compliance",
        title: "Compliance",
        body: [
          { p: "Completion is monitored. Persistent non-completion of mandatory training may be raised with the person's manager and handled in line with VOIS policies on mandatory training." },
        ],
      },
      {
        id: "review",
        title: "Ownership and review",
        body: [{ p: "This policy is owned by the AIDA team in partnership with Information Security. It is reviewed at least annually, and whenever the programme changes significantly." }],
      },
    ],
  },

  "privacy-policy": {
    path: "/privacy-policy",
    title: ["Privacy", "Policy"],
    summary:
      "How VOIS Shield collects, uses and protects personal information, and the rights available to you.",
    keyPoints: [
      "We use work information only, mainly from the VOIS people directory.",
      "It is used to deliver training and to improve the awareness programme.",
      "Access is limited to authorised people; information is never sold.",
      "You can ask to access or correct your information at any time.",
    ],
    sections: [
      {
        id: "controller",
        title: "Who is responsible",
        body: [
          { p: "VOIS is the controller of the personal information processed through VOIS Shield. The platform is built and operated on behalf of VOIS by the AIDA team." },
        ],
      },
      {
        id: "information",
        title: "Information we process",
        body: [
          { table: {
            head: ["Category", "Examples", "Source"],
            rows: [
              ["Identity and role", "Name, work email address, department, job role, location", "VOIS people directory"],
              ["Learning records", "Assigned training, completion, scores, points and badges", "VOIS Shield"],
              ["Programme participation", "How you take part in awareness activities", "VOIS Shield"],
              ["Technical information", "Sign-in details, browser type, security logs", "Your device and VOIS systems"],
            ],
          } },
          { p: "We do not collect passwords or other secrets, and we do not use personal information for advertising or profiling unrelated to the programme." },
        ],
      },
      {
        id: "purposes",
        title: "Purposes and legal basis",
        body: [
          { table: {
            head: ["Purpose", "Legal basis"],
            rows: [
              ["Delivering and recording mandatory training", "Legitimate interests of VOIS in protecting its people, customers and information; compliance with legal and regulatory obligations"],
              ["Showing you your own progress and achievements", "Legitimate interests"],
              ["Understanding awareness across teams and improving the programme", "Legitimate interests"],
              ["Keeping the platform secure and available", "Legitimate interests"],
            ],
          } },
          { p: "Team and organisation reports are aggregated wherever possible, so that individuals are not identified." },
        ],
      },
      {
        id: "sharing",
        title: "Who has access",
        body: [
          { ul: [
            "Authorised members of the AIDA team and Information Security who operate the programme.",
            "Managers, for the people in their teams, with results aggregated wherever possible.",
            "Approved service providers, such as VOIS-approved cloud hosting, acting only on VOIS instructions and under contract.",
          ] },
          { p: "We never sell personal information. We may disclose information where required by law." },
        ],
      },
      {
        id: "transfers",
        title: "International transfers",
        body: [
          { p: "VOIS operates in several countries. Where personal information is transferred across borders, VOIS applies appropriate safeguards in line with applicable data protection law and VOIS intra-group agreements." },
        ],
      },
      {
        id: "retention",
        title: "Retention",
        body: [
          { p: "Personal information is kept only for as long as it is needed for the purposes described above, and is then securely deleted or anonymised in accordance with the VOIS retention schedule." },
        ],
      },
      {
        id: "security",
        title: "Security",
        body: [
          { p: "Information is protected with technical and organisational measures, including encryption in transit and at rest, role-based access controls, single sign-on and activity logging." },
        ],
      },
      {
        id: "your-rights",
        title: "Your rights",
        body: [
          { p: "Depending on the law that applies to you, you may have the right to:" },
          { ul: [
            "access the personal information held about you;",
            "ask for inaccurate information to be corrected;",
            "object to, or ask us to restrict, certain processing;",
            "ask for your information to be deleted, where it is no longer needed.",
          ] },
          { p: "To exercise any of these rights, contact the VOIS privacy team or the AIDA team. You also have the right to complain to your local data protection authority." },
        ],
      },
      {
        id: "changes",
        title: "Changes to this policy",
        body: [{ p: "We may update this policy from time to time. The effective date at the top of this page shows when it was last changed." }],
      },
    ],
  },

  "cookie-notice": {
    path: "/cookie-notice",
    title: ["Cookie", "Notice"],
    summary: "The information VOIS Shield stores on your device, why it is needed, and how you can manage it.",
    keyPoints: [
      "VOIS Shield stores only what it needs to work and to remember your choices.",
      "There are no advertising cookies and no tracking across other websites.",
      "You can clear stored information in your browser at any time.",
    ],
    sections: [
      {
        id: "what-are-cookies",
        title: "About cookies and local storage",
        body: [
          { p: "Cookies and similar technologies, such as your browser's local storage, are small pieces of information saved on your device by a website. They allow the site to function correctly and to remember your choices between visits." },
        ],
      },
      {
        id: "what-we-use",
        title: "What VOIS Shield stores",
        body: [
          { table: {
            head: ["Category", "Purpose", "Duration"],
            rows: [
              ["Strictly necessary", "Keeps you signed in and protects your session.", "Until you sign out"],
              ["Saved work", "Keeps unsent drafts so that work is not lost if a page is closed.", "Until the draft is sent or discarded"],
              ["Preferences", "Remembers display choices, such as layout settings.", "Until cleared in your browser"],
            ],
          } },
          { p: "VOIS Shield does not use advertising or analytics cookies, and does not track you across other websites." },
        ],
      },
      {
        id: "managing",
        title: "Managing stored information",
        body: [
          { p: "You can delete cookies and site data at any time through your browser settings. Blocking strictly necessary storage will prevent you from signing in." },
        ],
      },
      {
        id: "changes",
        title: "Changes to this notice",
        body: [{ p: "If the way VOIS Shield uses cookies or local storage changes, this notice and its effective date will be updated." }],
      },
    ],
  },

  terms: {
    path: "/terms",
    title: ["Terms and", "Conditions"],
    summary: "The terms that govern access to and use of VOIS Shield.",
    keyPoints: [
      "VOIS Shield is for VOIS employees and other authorised users.",
      "You are responsible for activity under your account.",
      "Content belongs to VOIS and must stay within VOIS.",
    ],
    sections: [
      {
        id: "agreement",
        title: "Agreement",
        body: [
          { p: "By accessing VOIS Shield you agree to these Terms and Conditions, the Code of Conduct, the Security Awareness Policy and any other VOIS policies that apply to your role. If you do not agree, you must not use the platform." },
        ],
      },
      {
        id: "eligibility",
        title: "Eligibility and accounts",
        body: [
          { p: "VOIS Shield is available to VOIS employees and other people authorised by VOIS. Access is provided through your VOIS account. You are responsible for all activity carried out under your account and must keep your credentials confidential." },
        ],
      },
      {
        id: "acceptable-use",
        title: "Acceptable use",
        body: [
          { p: "You must use VOIS Shield only for its intended purpose and in accordance with the Code of Conduct. In particular, you must not attempt to disrupt, overload or circumvent the platform's security, or copy, modify or distribute its content outside VOIS." },
        ],
      },
      {
        id: "ownership",
        title: "Intellectual property",
        body: [
          { p: "VOIS Shield, including its software, training material and other content, is owned by VOIS or its licensors. You are granted a limited, non-transferable right to use it solely in connection with your work for VOIS." },
        ],
      },
      {
        id: "confidentiality",
        title: "Confidentiality",
        body: [
          { p: "Information made available through VOIS Shield is confidential to VOIS and must be handled in line with VOIS information classification and handling rules." },
        ],
      },
      {
        id: "availability",
        title: "Availability",
        body: [
          { p: "VOIS aims to keep VOIS Shield available and accurate, but does not guarantee uninterrupted access. The platform may be unavailable from time to time for maintenance, updates or reasons outside VOIS's control." },
        ],
      },
      {
        id: "suspension",
        title: "Suspension of access",
        body: [
          { p: "VOIS may suspend or withdraw access to VOIS Shield where these terms are breached, where it is necessary to protect the platform or its users, or when your relationship with VOIS ends." },
        ],
      },
      {
        id: "changes",
        title: "Changes to these terms",
        body: [
          { p: "VOIS may update these terms from time to time. Continued use of the platform after an update constitutes acceptance of the revised terms. The effective date at the top of this page shows the current version." },
        ],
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
  summary: "An overview of the pages available on VOIS Shield without signing in.",
};
