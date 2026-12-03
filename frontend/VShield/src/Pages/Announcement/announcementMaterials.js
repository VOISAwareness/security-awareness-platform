// Ready-made material for the announcement email editor (the Scenario email
// editor in its "announcement" mode): email-body templates and elements, in
// place of the phishing lures and credential screens a scenario uses.
//
// The HTML is flowing markup with canvas-item markers, as the scenario's
// templates are; the editor lays it out on the page (canvasLayout.js).
// Nothing here carries an On-Click: each template's button is a plain button
// whose On-Click the author sets (the announcement can't go on without one,
// announcementActions.announcementProblem). Elements arrive the same way.
//
// Templates are grouped by `section` (the Templates menu heads each group),
// so they must stay in section order.

// The fx an announcement can use, in its subject and its body: only the name,
// because announcement-sender fills in @UserName and nothing else (it knows
// nothing more about the person). Anything else would be sent as typed.
export const ANNOUNCEMENT_FX = Object.freeze([
  { label: "@UserName", code: "{{userName}}", desc: "Recipient's full name" },
]);

// A button with no On-Click yet: select it and choose one in On Click.
const BUTTON = (label, colour) => `
        <div class="vshield-canvas-item vshield-custom-btn" data-type="button" style="position:relative;display:block;text-align:center;margin:16px 0 20px 0;cursor:move;">
          <a href="#" onclick="return false;" style="background-color:${colour};color:#ffffff;text-decoration:none;padding:10px 26px;border-radius:6px;font-weight:700;display:inline-block;cursor:pointer;" contenteditable="true">${label}</a>
        </div>`;

// One block of text in the card's body.
const text = (html) => `
        <div class="vshield-canvas-item" data-type="text" style="position:relative;display:block;padding:0 20px;margin:0 0 12px 0;color:#1E293B;font-size:13px;line-height:1.55;cursor:move;">
          ${html}
        </div>`;

const para = (html, style = "margin:0;") => `<p contenteditable="true" style="${style}">${html}</p>`;
const greeting = (word = "Dear") => para(`${word} <strong>{{userName}}</strong>,`, "margin:16px 0 0 0;");
const heading = (label, colour = "#0F172A") =>
  `<h3 contenteditable="true" style="margin:0 0 6px 0;font-size:13px;font-weight:800;color:${colour};">${label}</h3>`;
const list = (items, ordered = false) => {
  const tag = ordered ? "ol" : "ul";
  return `<${tag} contenteditable="true" style="margin:0;padding-left:20px;">${items.map((i) => `<li style="margin:0 0 4px 0;">${i}</li>`).join("")}</${tag}>`;
};
// A two- or three-column table; the first row is its header.
const table = (rows, accent = "#F1F5F9") => {
  const [head, ...body] = rows;
  const cell = "padding:7px 10px;border:1px solid #E2E8F0;text-align:left;vertical-align:top;";
  return `<table contenteditable="true" style="width:100%;border-collapse:collapse;font-size:12px;">
            <tr>${head.map((h) => `<th style="${cell}background-color:${accent};font-weight:800;color:#0F172A;">${h}</th>`).join("")}</tr>
            ${body.map((r) => `<tr>${r.map((c) => `<td style="${cell}color:#334155;">${c}</td>`).join("")}</tr>`).join("\n            ")}
          </table>`;
};
// A tinted box inside the body (a warning, a tip, a key fact).
const callout = (html, bg, border, colour) => `
        <div class="vshield-canvas-item" data-type="card" style="position:relative;display:block;margin:0 20px 12px 20px;padding:10px 14px;background-color:${bg};border-left:4px solid ${border};border-radius:6px;color:${colour};font-size:12px;line-height:1.5;cursor:move;">
          <p contenteditable="true" style="margin:0;">${html}</p>
        </div>`;

// The email: a header strip (optional eyebrow line), the blocks, the button
// and the sender's sign-off.
const email = ({ colour, eyebrow, title, blocks, button, from }) => `
      <div class="vshield-canvas-item" data-type="card" style="position:relative;display:block;max-width:600px;margin:10px auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:none;font-family:Arial,Helvetica,sans-serif;">
        <div class="vshield-canvas-item" data-type="element" style="position:relative;display:block;background-color:${colour};padding:18px 22px;cursor:move;">
          ${eyebrow ? `<p contenteditable="true" style="margin:0 0 4px 0;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:rgba(255,255,255,0.8);outline:none;">${eyebrow}</p>` : ""}
          <h2 contenteditable="true" style="color:#ffffff;margin:0;font-size:18px;font-weight:900;outline:none;">${title}</h2>
        </div>${blocks.join("")}${BUTTON(button, colour)}
        <div class="vshield-canvas-item" data-type="text" style="position:relative;display:block;padding:12px 20px 16px 20px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;line-height:1.5;cursor:move;">
          <p contenteditable="true" style="margin:0;">${from}</p>
        </div>
      </div>
    `;

const AMBER = ["#FEF3C7", "#F59E0B", "#78350F"];
const BLUE = ["#EFF6FF", "#2563EB", "#1E3A8A"];
const GREEN = ["#F0FDF4", "#16A34A", "#14532D"];
const RED = ["#FEF2F2", "#DC2626", "#7F1D1D"];

export const ANNOUNCEMENT_TEMPLATES = [
  // ---------------------------------------------------------------- Security & Compliance
  {
    id: "ann-policy-update",
    section: "Security & Compliance",
    name: "Policy Update (Acceptable Use)",
    html: email({
      colour: "#E60000",
      eyebrow: "Policy update · Effective 1 March",
      title: "Our Acceptable Use Policy Has Changed",
      blocks: [
        text(greeting()),
        text(
          para(
            "We have updated the <strong>Acceptable Use Policy</strong>, which explains how company devices, accounts and data may be used. The update reflects new ways of working, including AI tools and personal devices. Please read the summary below and acknowledge that you have understood it.",
          ),
        ),
        text(
          heading("What's changing") +
            list([
              "<strong>AI tools:</strong> company, customer or colleague data must only be entered into approved AI tools listed on the intranet.",
              "<strong>Personal devices:</strong> work email and chat may be used on a personal phone only through the managed apps.",
              "<strong>File sharing:</strong> share files with people outside the company only from approved storage, never from personal accounts.",
              "<strong>Reporting:</strong> a lost or stolen device must be reported to the Service Desk within 24 hours.",
            ]),
        ),
        text(
          heading("Key dates") +
            table([
              ["Date", "What happens"],
              ["1 February", "The updated policy is published on the intranet"],
              ["1 March", "The policy takes effect"],
              ["15 March", "Last day to acknowledge this announcement"],
            ]),
        ),
        callout("<strong>Why it matters:</strong> most data leaks start with a well-meant shortcut. These rules protect you, our customers and the company.", ...BLUE),
      ],
      button: "I have read and understood the policy",
      from: "Information Security &amp; Compliance · Questions? Reply to this email or contact your Information Security Partner.",
    }),
  },
  {
    id: "ann-phishing-alert",
    section: "Security & Compliance",
    name: "Security Alert (Active Scam)",
    html: email({
      colour: "#0F172A",
      eyebrow: "Security alert · Please read today",
      title: "Fake Payroll Emails Are Targeting Staff",
      blocks: [
        text(greeting("Hello")),
        text(
          para(
            "Since Monday, several colleagues have received emails that claim to come from our payroll provider. They say a payment has been held and ask you to \"confirm your bank details\" through a link. <strong>These emails are not genuine.</strong> Payroll will never ask for your bank details by email.",
          ),
        ),
        text(
          heading("How to spot them") +
            list([
              "The sender's address is close to, but not exactly, the provider's real one.",
              "The message is urgent: \"within 24 hours\" or \"your salary will be delayed\".",
              "The link goes to a page that asks you to sign in or enter bank details.",
              "The greeting is generic, or your name is spelled oddly.",
            ]),
        ),
        text(
          heading("What to do") +
            list(
              [
                "Don't click the link or open any attachment.",
                "Report the email with the <strong>Report Phishing</strong> button in Outlook.",
                "Delete it once it has been reported.",
              ],
              true,
            ),
        ),
        callout("<strong>Already clicked or entered details?</strong> That's okay, tell us straight away. Call the Service Desk and say \"possible phishing\": the sooner we know, the easier it is to protect your account.", ...RED),
      ],
      button: "I know what to look for",
      from: "Security Operations Centre · Never share your password with anyone, including IT.",
    }),
  },
  {
    id: "ann-mandatory-training",
    section: "Security & Compliance",
    name: "Mandatory Training Assignment",
    html: email({
      colour: "#1D4ED8",
      eyebrow: "Mandatory training · 30 minutes",
      title: "Your Annual Security &amp; Privacy Training",
      blocks: [
        text(greeting("Hi")),
        text(
          para(
            "This year's security and privacy training is now open. Everyone completes it once a year, as our regulators and customers expect. It is split into short modules, so you can take it in one go or a few minutes at a time.",
          ),
        ),
        text(
          heading("What it covers") +
            table([
              ["Module", "Time"],
              ["Spotting phishing and scams", "8 min"],
              ["Passwords and sign-in", "6 min"],
              ["Handling personal data", "10 min"],
              ["Working safely away from the office", "6 min"],
            ]),
        ),
        callout("<strong>Complete it by 31 March.</strong> You'll earn points and a badge in My Space when you finish.", ...AMBER),
      ],
      button: "Acknowledge and start",
      from: "Learning &amp; Development with Information Security · Need help? Contact the Learning team.",
    }),
  },
  // ---------------------------------------------------------------- IT & Operations
  {
    id: "ann-maintenance",
    section: "IT & Operations",
    name: "Planned Maintenance",
    html: email({
      colour: "#475569",
      eyebrow: "Service notice",
      title: "Planned Maintenance This Weekend",
      blocks: [
        text(greeting("Hello")),
        text(para("We are upgrading core systems this weekend to improve speed and security. Some services will be unavailable for a few hours. No action is needed from you beyond saving your work.")),
        text(
          table([
            ["Service", "When", "Impact"],
            ["Email and calendar", "Sat 22:00 to Sun 01:00", "Unavailable"],
            ["VPN and remote access", "Sat 23:00 to Sun 02:00", "Unavailable"],
            ["Intranet", "Sat 22:00 to Sat 23:00", "Read-only"],
          ]),
        ),
        callout("<strong>Before you log off on Saturday:</strong> save and close open documents, and restart your laptop on Monday morning to pick up the update.", ...BLUE),
      ],
      button: "Noted",
      from: "IT Operations · Live status: the Service Status page on the intranet.",
    }),
  },
  {
    id: "ann-new-tool",
    section: "IT & Operations",
    name: "New System Launch",
    html: email({
      colour: "#2563EB",
      eyebrow: "Coming soon",
      title: "One Place for Chat, Meetings and Files",
      blocks: [
        text(greeting("Hi")),
        text(para("From next month, team chat, meetings and file sharing move into one collaboration tool. Your existing files and channels will be moved for you, so there is nothing to copy across.")),
        text(
          heading("Timeline") +
            table([
              ["When", "What happens"],
              ["Week 1", "Pilot with the IT and Communications teams"],
              ["Week 2", "Everyone gets access; drop-in help sessions start"],
              ["Week 4", "The old chat tool becomes read-only"],
            ]),
        ),
        text(heading("Getting ready") + list(["Watch the five-minute introduction on the intranet.", "Join a drop-in session if you'd like a guided tour.", "Keep using the old tool until your access arrives."])),
      ],
      button: "Thanks, I'm ready",
      from: "Digital Workplace team · Questions? Ask in the Help channel or contact the Service Desk.",
    }),
  },
  // ---------------------------------------------------------------- People & Culture
  {
    id: "ann-survey",
    section: "People & Culture",
    name: "Employee Engagement Survey",
    html: email({
      colour: "#DB2777",
      eyebrow: "Your voice matters",
      title: "Our Employee Survey Is Open",
      blocks: [
        text(greeting("Hello")),
        text(para("Tell us what is working and what we could do better. The survey takes about ten minutes and is <strong>completely anonymous</strong>: results are only shown for groups of ten people or more.")),
        text(heading("Last year you told us, so we...") + list(["asked for clearer career paths, so we launched the new career framework;", "wanted more flexibility, so teams now agree their own office days;", "asked for better tools, so we're rolling out a new collaboration platform."])),
        callout("The survey closes on <strong>30 April</strong>.", ...GREEN),
      ],
      button: "I'll take part",
      from: "People &amp; Culture",
    }),
  },
  {
    id: "ann-benefits",
    section: "People & Culture",
    name: "Benefits Enrolment",
    html: email({
      colour: "#0F766E",
      eyebrow: "Benefits · Enrolment window",
      title: "Choose Your Benefits for Next Year",
      blocks: [
        text(greeting()),
        text(para("The annual benefits window is open. This is your chance to review your health cover, pension contribution and wellbeing allowance for the year ahead. If you change nothing, this year's choices carry over.")),
        text(
          heading("What's new this year") +
            list(["A higher wellbeing allowance, usable for gym, classes or mental-health apps.", "Dental cover can now include your partner and children.", "A pension calculator shows the effect of each contribution level."]),
        ),
        callout("<strong>The window closes on 15 November.</strong> Changes take effect on 1 January.", ...AMBER),
      ],
      button: "I've noted the deadline",
      from: "Reward &amp; Benefits team · Questions? Contact the HR Service Centre.",
    }),
  },
  // ---------------------------------------------------------------- Leadership
  {
    id: "ann-leadership-message",
    section: "Leadership",
    name: "Message from the CEO",
    html: email({
      colour: "#111827",
      eyebrow: "A message from our Chief Executive",
      title: "Thank You, and What Comes Next",
      blocks: [
        text(greeting()),
        text(para("As we close the quarter, I want to thank you. We met our customer-satisfaction goal for the first time in two years, and we did it while protecting the trust our customers place in us.")),
        text(
          heading("Highlights") +
            list(["Customer satisfaction up 6 points.", "Our network reliability reached 99.95%.", "Over 4,000 of you completed security training early."]),
        ),
        text(
          heading("Our focus next quarter") +
            list(["Keeping customer data safe in everything we build.", "Making it simpler for customers to reach the right person first time.", "Investing in your skills, with new learning paths in My Space."], true),
        ),
        text(para("I'll talk about all of this at the town hall and answer your questions there.", "margin:0;font-style:italic;")),
      ],
      button: "Thank you",
      from: "Chief Executive, on behalf of the Leadership Team",
    }),
  },
  // ---------------------------------------------------------------- Events
  {
    id: "ann-town-hall",
    section: "Events",
    name: "Town Hall Invitation",
    html: email({
      colour: "#E60000",
      eyebrow: "You're invited",
      title: "Quarterly Town Hall",
      blocks: [
        text(greeting("Hi")),
        text(para("Join the leadership team for the quarter's results, our plans for the next one and an open Q&amp;A. Send your questions in advance, anonymously if you prefer.")),
        text(
          table([
            ["Time", "Agenda"],
            ["10:00", "Welcome and the quarter in numbers"],
            ["10:15", "Customer and product update"],
            ["10:35", "Security: what we learned this quarter"],
            ["10:45", "Open Q&amp;A"],
          ]),
        ),
        callout("<strong>Thursday 10:00 to 11:00</strong> · Main auditorium, or online through the link in your calendar invite.", ...BLUE),
      ],
      button: "I'll attend",
      from: "Internal Communications",
    }),
  },
  {
    id: "ann-awareness-week",
    section: "Events",
    name: "Cyber Awareness Week",
    html: email({
      colour: "#7C3AED",
      eyebrow: "Cyber Awareness Week · 14 to 18 October",
      title: "Five Days, Five Habits That Keep Us Safe",
      blocks: [
        text(greeting("Hello")),
        text(para("Every day next week there's a 20-minute live session, a quick quiz and a prize draw. Every session you attend earns points and badges in My Space.")),
        text(
          table([
            ["Day", "Topic"],
            ["Monday", "Spotting phishing in email and messages"],
            ["Tuesday", "Passphrases and password managers"],
            ["Wednesday", "Safe travel and public Wi-Fi"],
            ["Thursday", "Protecting customer data"],
            ["Friday", "Quiz final and prize draw"],
          ]),
        ),
      ],
      button: "Count me in",
      from: "Information Security · Sessions are recorded for anyone who can't attend live.",
    }),
  },
];

export const ANNOUNCEMENT_ELEMENTS = [
  { id: "ack-button", label: "Acknowledge Button", desc: "An \"I acknowledge\" button: set its On-Click" },
  { id: "key-points", label: "Key Points Box", desc: "A short list of what has changed" },
  { id: "deadline", label: "Deadline Banner", desc: "Amber strip with the date to act by" },
  { id: "training-callout", label: "Training Callout", desc: "A card pointing to the training to take" },
  { id: "header-banner", label: "Header Banner", desc: "Coloured strip with the team's name and a headline" },
  { id: "info-note", label: "Info Note", desc: "A blue \"good to know\" box for helpful context" },
  { id: "key-dates", label: "Key Dates", desc: "A small table of dates and what happens on each" },
  { id: "event-details", label: "Event Details", desc: "When, where and how to join" },
  { id: "leader-quote", label: "Leader Quote", desc: "A quotation with the speaker's name and role" },
  { id: "next-steps", label: "Next Steps", desc: "Numbered steps to follow" },
  { id: "divider", label: "Divider", desc: "A thin line between sections" },
  { id: "contact-footer", label: "Contact Footer", desc: "Who to contact, and the sender's sign-off" },
];

/** The HTML for one element (no On-Click: the author sets it). */
export function announcementElementHtml(elementId, elemId) {
  switch (elementId) {
    case "ack-button":
      return `
          <div id="${elemId}" class="vshield-canvas-item vshield-custom-btn" data-type="button" style="position:relative;display:inline-block;cursor:move;">
            <a href="#" onclick="return false;" style="background-color:#E60000;color:#ffffff;text-decoration:none;padding:10px 26px;border-radius:6px;font-weight:700;display:inline-block;cursor:pointer;" contenteditable="true">I acknowledge</a>
          </div>`;
    case "key-points":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:14px 18px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;margin:12px auto;font-family:sans-serif;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <h4 contenteditable="true" style="margin:0 0 6px 0;font-size:13px;font-weight:700;color:#0F172A;outline:none;">What's changing</h4>
            </div>
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <ul contenteditable="true" style="margin:0;padding-left:18px;font-size:12px;color:#334155;line-height:1.6;outline:none;">
                <li>First change</li><li>Second change</li><li>Third change</li>
              </ul>
            </div>
          </div>`;
    case "deadline":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:10px 14px;background-color:#FEF3C7;border:1px solid #F59E0B;border-radius:6px;margin:12px auto;font-family:sans-serif;cursor:move;">
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="vshield-canvas-item" data-type="shape" style="background-color:#D97706;color:#FFFFFF;font-size:9px;font-weight:800;padding:2px 6px;border-radius:3px;text-transform:uppercase;cursor:move;" contenteditable="true">Deadline</span>
              <span class="vshield-canvas-item" data-type="text" contenteditable="true" style="outline:none;font-size:12px;font-weight:600;color:#92400E;flex:1;cursor:move;">Please complete this by Friday, 5 pm.</span>
            </div>
          </div>`;
    case "training-callout":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:16px 20px;background-color:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;margin:14px auto;font-family:sans-serif;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <h4 contenteditable="true" style="margin:0 0 4px 0;font-size:13px;font-weight:700;color:#1D4ED8;outline:none;">Training for you</h4>
            </div>
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <div contenteditable="true" style="outline:none;font-size:12px;color:#1E3A8A;line-height:1.5;">A short course on this topic is waiting in My Training. It takes about 15 minutes.</div>
            </div>
          </div>`;
    case "header-banner":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:18px 22px;background-color:#E60000;border-radius:8px;margin:12px auto;font-family:sans-serif;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <p contenteditable="true" style="outline:none;margin:0 0 4px 0;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#FFE4E6;">Internal Communications</p>
            </div>
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <h2 contenteditable="true" style="outline:none;margin:0;font-size:18px;font-weight:900;color:#FFFFFF;">Your headline here</h2>
            </div>
          </div>`;
    case "info-note":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:12px 16px;background-color:#EFF6FF;border-left:4px solid #2563EB;border-radius:6px;margin:12px auto;font-family:sans-serif;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <p contenteditable="true" style="outline:none;margin:0;font-size:12px;color:#1E3A8A;line-height:1.5;"><strong>Good to know:</strong> add helpful context here.</p>
            </div>
          </div>`;
    case "key-dates":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:14px 18px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;margin:12px auto;font-family:sans-serif;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <h4 contenteditable="true" style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#0F172A;outline:none;">Key dates</h4>
            </div>
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <table contenteditable="true" style="outline:none;width:100%;border-collapse:collapse;font-size:12px;">
                <tr><td style="padding:6px 10px;border-top:1px solid #E2E8F0;font-weight:700;color:#0F172A;white-space:nowrap;">1 March</td><td style="padding:6px 10px;border-top:1px solid #E2E8F0;color:#334155;">Announcement goes out</td></tr><tr><td style="padding:6px 10px;border-top:1px solid #E2E8F0;font-weight:700;color:#0F172A;white-space:nowrap;">15 March</td><td style="padding:6px 10px;border-top:1px solid #E2E8F0;color:#334155;">Deadline to complete</td></tr><tr><td style="padding:6px 10px;border-top:1px solid #E2E8F0;font-weight:700;color:#0F172A;white-space:nowrap;">31 March</td><td style="padding:6px 10px;border-top:1px solid #E2E8F0;color:#334155;">Change takes effect</td></tr>
              </table>
            </div>
          </div>`;
    case "event-details":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:14px 18px;background-color:#F5F3FF;border:1px solid #DDD6FE;border-radius:8px;margin:12px auto;font-family:sans-serif;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <h4 contenteditable="true" style="margin:0 0 6px 0;font-size:13px;font-weight:700;color:#5B21B6;outline:none;">Event details</h4>
            </div>
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <p contenteditable="true" style="outline:none;margin:0;font-size:12px;color:#4C1D95;line-height:1.7;"><strong>When:</strong> Thursday, 10:00 to 11:00<br><strong>Where:</strong> Main auditorium<br><strong>Online:</strong> the joining link is in your calendar invite</p>
            </div>
          </div>`;
    case "leader-quote":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:16px 20px;background-color:#F8FAFC;border-left:4px solid #0F172A;border-radius:6px;margin:12px auto;font-family:sans-serif;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <p contenteditable="true" style="outline:none;margin:0;font-size:14px;font-style:italic;color:#0F172A;line-height:1.5;">&ldquo;Keeping our customers' trust is everyone's job, every day.&rdquo;</p>
            </div>
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <p contenteditable="true" style="outline:none;margin:8px 0 0 0;font-size:11px;font-weight:700;color:#475569;">Name Surname, Chief Executive</p>
            </div>
          </div>`;
    case "next-steps":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:14px 18px;background-color:#F0FDF4;border:1px solid #BBF7D0;border-radius:8px;margin:12px auto;font-family:sans-serif;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <h4 contenteditable="true" style="margin:0 0 6px 0;font-size:13px;font-weight:700;color:#166534;outline:none;">What to do next</h4>
            </div>
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <ol contenteditable="true" style="outline:none;margin:0;padding-left:18px;font-size:12px;color:#14532D;line-height:1.6;">
                <li>Read the update</li><li>Acknowledge it with the button</li><li>Ask your manager if anything is unclear</li>
              </ol>
            </div>
          </div>`;
    case "divider":
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="shape" style="position:relative;display:block;width:100%;max-width:560px;height:0;border-top:1px solid #CBD5E1;margin:16px auto;cursor:move;"></div>`;
    case "contact-footer":
    default:
      return `
          <div id="${elemId}" class="vshield-canvas-item" data-type="card" style="position:relative;display:block;width:100%;max-width:560px;padding:14px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;margin:20px auto 10px auto;font-family:sans-serif;text-align:center;cursor:move;">
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;">
              <p contenteditable="true" style="outline:none;margin:0;font-size:11px;color:#475569;line-height:1.5;">Questions? Contact the Information Security team.</p>
            </div>
            <div class="vshield-canvas-item" data-type="text" style="cursor:move;margin-top:4px;">
              <p contenteditable="true" style="outline:none;margin:0;font-size:10px;color:#94A3B8;">Information Security &middot; Internal announcement</p>
            </div>
          </div>`;
  }
}
