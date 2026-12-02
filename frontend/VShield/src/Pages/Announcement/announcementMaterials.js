// Ready-made material for the announcement email editor (the Scenario email
// editor in its "announcement" mode): email-body templates and elements, in
// place of the phishing lures and credential screens a scenario uses.
//
// The HTML is flowing markup with canvas-item markers, as the scenario's
// templates are; the editor lays it out on the page (canvasLayout.js). Each
// template's main button already carries the plain acknowledgement
// On-Click ({{ackLink}}, services/announcementActions.js); the author can
// change it to one of the other two. Elements arrive with no On-Click.
//
// Templates are grouped by `section` (the Templates menu heads each group),
// so they must stay in section order.

import { ACK_LINK } from "../../services/announcementActions.js";

const ACK_BUTTON = (label, colour) => `
        <div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-action="ack" data-url="${ACK_LINK}" style="position:relative;display:block;text-align:center;margin:16px 0 20px 0;cursor:move;">
          <a href="${ACK_LINK}" data-action="ack" onclick="return false;" style="background-color:${colour};color:#ffffff;text-decoration:none;padding:10px 26px;border-radius:6px;font-weight:700;display:inline-block;cursor:pointer;" contenteditable="true">${label}</a>
        </div>`;

const card = (headerColour, heading, body, button, from = "Sent by Information Security. Questions? Reply to this email.") => `
      <div class="vshield-canvas-item" data-type="card" style="position:relative;display:block;max-width:560px;margin:10px auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:none;">
        <div class="vshield-canvas-item" data-type="element" style="position:relative;display:block;background-color:${headerColour};padding:16px 20px;cursor:move;">
          <h2 contenteditable="true" style="color:#ffffff;margin:0;font-size:16px;font-weight:900;outline:none;">${heading}</h2>
        </div>
        <div class="vshield-canvas-item" data-type="text" style="position:relative;display:block;padding:20px;color:#1E293B;font-size:13px;line-height:1.5;cursor:move;">
          ${body}
        </div>${button}
        <div class="vshield-canvas-item" data-type="text" style="position:relative;display:block;padding:0 20px 16px 20px;font-size:11px;color:#64748B;cursor:move;">
          <p contenteditable="true" style="margin:0;">${from}</p>
        </div>
      </div>
    `;

export const ANNOUNCEMENT_TEMPLATES = [
  {
    id: "ann-policy-update",
    section: "Security & Compliance",
    name: "Policy Update",
    html: card(
      "#E60000",
      "Information Security Policy Update",
      `<p contenteditable="true" style="margin-top:0;">Dear <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">We have updated the Acceptable Use Policy. The main changes cover personal devices, file sharing and the use of AI tools with company data.</p>
          <p contenteditable="true" style="margin-bottom:0;">Please read the summary and confirm you have understood it.</p>`,
      ACK_BUTTON("I have read and understood", "#E60000"),
    ),
  },
  {
    id: "ann-security-bulletin",
    section: "Security & Compliance",
    name: "Security Bulletin",
    html: card(
      "#0F172A",
      "Security Bulletin: Active Phishing Campaign",
      `<p contenteditable="true" style="margin-top:0;">Hello <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">We are seeing emails that pretend to come from our payroll provider and ask you to "confirm your bank details". They are not genuine.</p>
          <p contenteditable="true" style="margin-bottom:0;">Do not click their links. Report them with the Report Phishing button in Outlook.</p>`,
      ACK_BUTTON("Got it", "#0F172A"),
    ),
  },
  {
    id: "ann-mandatory-training",
    section: "Security & Compliance",
    name: "Mandatory Training",
    html: card(
      "#1D4ED8",
      "Your Annual Security Awareness Training",
      `<p contenteditable="true" style="margin-top:0;">Hi <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">This year's security awareness training is now open. It takes about 20 minutes and must be completed within 14 days.</p>
          <p contenteditable="true" style="margin-bottom:0;">Select the button below to acknowledge and start.</p>`,
      ACK_BUTTON("Acknowledge and start training", "#1D4ED8"),
    ),
  },
  {
    id: "ann-data-protection",
    section: "Security & Compliance",
    name: "Data Protection Reminder",
    html: card(
      "#0E7490",
      "Handling Personal Data: A Reminder",
      `<p contenteditable="true" style="margin-top:0;">Hi <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">Customer and colleague data must only be stored in approved systems. A few reminders:</p>
          <ul contenteditable="true" style="margin:8px 0;padding-left:18px;"><li>Don't email spreadsheets of personal data outside the company.</li><li>Lock your screen whenever you step away.</li><li>Report a suspected data breach to the Data Protection Office straight away.</li></ul>
          <p contenteditable="true" style="margin-bottom:0;">Thank you for keeping our customers' trust.</p>`,
      ACK_BUTTON("I understand", "#0E7490"),
      "Sent by the Data Protection Office. Questions? Reply to this email.",
    ),
  },
  {
    id: "ann-maintenance",
    section: "IT & Operations",
    name: "Planned Maintenance",
    html: card(
      "#475569",
      "Planned Maintenance: Email and VPN",
      `<p contenteditable="true" style="margin-top:0;">Hello <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">Email and VPN will be unavailable on <strong>Saturday from 22:00 to 02:00</strong> while we upgrade our servers.</p>
          <p contenteditable="true" style="margin-bottom:0;">Save your work before it starts. Nothing else needs to be done.</p>`,
      ACK_BUTTON("Noted", "#475569"),
      "Sent by IT Operations. Questions? Contact the Service Desk.",
    ),
  },
  {
    id: "ann-new-tool",
    section: "IT & Operations",
    name: "New Tool Launch",
    html: card(
      "#2563EB",
      "Introducing Our New Collaboration Tool",
      `<p contenteditable="true" style="margin-top:0;">Hi <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">From next month we are moving team chat and file sharing to one place. Your existing files will be moved for you.</p>
          <p contenteditable="true" style="margin-bottom:0;">A short guide and drop-in help sessions are available on the intranet.</p>`,
      ACK_BUTTON("Thanks, I'm ready", "#2563EB"),
      "Sent by Digital Workplace. Questions? Contact the Service Desk.",
    ),
  },
  {
    id: "ann-outage-resolved",
    section: "IT & Operations",
    name: "Incident Resolved",
    html: card(
      "#16A34A",
      "Service Restored",
      `<p contenteditable="true" style="margin-top:0;">Hello <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">The issue affecting sign-in to internal applications this morning has been fixed. All services are working normally.</p>
          <p contenteditable="true" style="margin-bottom:0;">If you still have trouble, restart your device, then contact the Service Desk.</p>`,
      ACK_BUTTON("Thanks for the update", "#16A34A"),
      "Sent by IT Operations. Questions? Contact the Service Desk.",
    ),
  },
  {
    id: "ann-welcome",
    section: "People & Culture",
    name: "Welcome New Joiners",
    html: card(
      "#9333EA",
      "Please Welcome Our New Colleagues",
      `<p contenteditable="true" style="margin-top:0;">Hi <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">This month we welcome twelve new colleagues across Sales, Engineering and Finance.</p>
          <p contenteditable="true" style="margin-bottom:0;">Say hello when you see them, and help them find their way around.</p>`,
      ACK_BUTTON("Welcome aboard!", "#9333EA"),
      "Sent by People & Culture.",
    ),
  },
  {
    id: "ann-survey",
    section: "People & Culture",
    name: "Employee Survey",
    html: card(
      "#DB2777",
      "Our Annual Employee Survey Is Open",
      `<p contenteditable="true" style="margin-top:0;">Hello <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">Tell us what is working and what we could do better. The survey takes about ten minutes and is anonymous.</p>
          <p contenteditable="true" style="margin-bottom:0;">It closes at the end of the month.</p>`,
      ACK_BUTTON("I'll take part", "#DB2777"),
      "Sent by People & Culture.",
    ),
  },
  {
    id: "ann-hybrid-working",
    section: "People & Culture",
    name: "Workplace Update",
    html: card(
      "#0F766E",
      "Update to Our Hybrid Working Guidelines",
      `<p contenteditable="true" style="margin-top:0;">Dear <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">We have refreshed the hybrid working guidelines after your feedback. Teams now agree their own office days with their manager.</p>
          <p contenteditable="true" style="margin-bottom:0;">The full guidelines are on the intranet.</p>`,
      ACK_BUTTON("I have read the update", "#0F766E"),
      "Sent by People & Culture.",
    ),
  },
  {
    id: "ann-leadership-message",
    section: "Leadership",
    name: "Message from Leadership",
    html: card(
      "#111827",
      "A Message from Our Chief Executive",
      `<p contenteditable="true" style="margin-top:0;">Dear <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">Thank you for everything you did this quarter. We met our goals because of the care you show our customers every day.</p>
          <p contenteditable="true" style="margin-bottom:0;">Next quarter our focus is simple: keep customers' data safe and our service reliable.</p>`,
      ACK_BUTTON("Thank you", "#111827"),
      "On behalf of the Leadership Team.",
    ),
  },
  {
    id: "ann-town-hall",
    section: "Leadership",
    name: "Town Hall Invitation",
    html: card(
      "#E60000",
      "You're Invited: Quarterly Town Hall",
      `<p contenteditable="true" style="margin-top:0;">Hi <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">Join the leadership team for results, plans and an open Q&amp;A.</p>
          <p contenteditable="true" style="margin-bottom:0;"><strong>When:</strong> Thursday, 10:00 to 11:00<br><strong>Where:</strong> Main auditorium and online</p>`,
      ACK_BUTTON("I'll attend", "#E60000"),
      "Sent by Internal Communications.",
    ),
  },
  {
    id: "ann-event",
    section: "Events",
    name: "Event / Awareness Week",
    html: card(
      "#7C3AED",
      "Cyber Awareness Week",
      `<p contenteditable="true" style="margin-top:0;">Hello <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">Join us next week for short sessions on passwords, phishing and staying safe while travelling. Earn points and badges in My Space for every session you attend.</p>`,
      ACK_BUTTON("Count me in", "#7C3AED"),
    ),
  },
  {
    id: "ann-newsletter",
    section: "Events",
    name: "Monthly Newsletter",
    html: card(
      "#1D4ED8",
      "This Month at a Glance",
      `<p contenteditable="true" style="margin-top:0;">Hello <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">Here is what happened this month and what's coming up:</p>
          <ul contenteditable="true" style="margin:8px 0;padding-left:18px;"><li>Our new office opened in the city centre.</li><li>Cyber Awareness Week starts on the 14th.</li><li>Volunteering days are now open for booking.</li></ul>
          <p contenteditable="true" style="margin-bottom:0;">Have a story to share? Reply to this email.</p>`,
      ACK_BUTTON("Read", "#1D4ED8"),
      "Sent by Internal Communications.",
    ),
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
