// Ready-made material for the announcement email editor (the Scenario email
// editor in its "announcement" mode): email-body templates and elements, in
// place of the phishing lures and credential screens a scenario uses.
//
// The HTML is flowing markup with canvas-item markers, as the scenario's
// templates are; the editor lays it out on the page (canvasLayout.js). Each
// template's main button already carries the plain acknowledgement
// On-Click ({{ackLink}}, services/announcementActions.js); the author can
// change it to one of the other three. Elements arrive with no On-Click.

import { ACK_LINK } from "../../services/announcementActions";

const ACK_BUTTON = (label, colour) => `
        <div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-action="ack" data-url="${ACK_LINK}" style="position:relative;display:block;text-align:center;margin:16px 0 20px 0;cursor:move;">
          <a href="${ACK_LINK}" data-action="ack" onclick="return false;" style="background-color:${colour};color:#ffffff;text-decoration:none;padding:10px 26px;border-radius:6px;font-weight:700;display:inline-block;cursor:pointer;" contenteditable="true">${label}</a>
        </div>`;

const card = (headerColour, heading, body, button) => `
      <div class="vshield-canvas-item" data-type="card" style="position:relative;display:block;max-width:560px;margin:10px auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:none;">
        <div class="vshield-canvas-item" data-type="element" style="position:relative;display:block;background-color:${headerColour};padding:16px 20px;cursor:move;">
          <h2 contenteditable="true" style="color:#ffffff;margin:0;font-size:16px;font-weight:900;outline:none;">${heading}</h2>
        </div>
        <div class="vshield-canvas-item" data-type="text" style="position:relative;display:block;padding:20px;color:#1E293B;font-size:13px;line-height:1.5;cursor:move;">
          ${body}
        </div>${button}
        <div class="vshield-canvas-item" data-type="text" style="position:relative;display:block;padding:0 20px 16px 20px;font-size:11px;color:#64748B;cursor:move;">
          <p contenteditable="true" style="margin:0;">Sent by Information Security. Questions? Reply to this email.</p>
        </div>
      </div>
    `;

export const ANNOUNCEMENT_TEMPLATES = [
  {
    id: "ann-policy-update",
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
    id: "ann-event",
    name: "Event / Awareness Week",
    html: card(
      "#7C3AED",
      "Cyber Awareness Week",
      `<p contenteditable="true" style="margin-top:0;">Hello <strong>{{userName}}</strong>,</p>
          <p contenteditable="true">Join us next week for short sessions on passwords, phishing and staying safe while travelling. Earn points and badges in My Space for every session you attend.</p>`,
      ACK_BUTTON("Count me in", "#7C3AED"),
    ),
  },
];

export const ANNOUNCEMENT_ELEMENTS = [
  { id: "ack-button", label: "Acknowledge Button", desc: "An \"I acknowledge\" button: set its On-Click" },
  { id: "key-points", label: "Key Points Box", desc: "A short list of what has changed" },
  { id: "deadline", label: "Deadline Banner", desc: "Amber strip with the date to act by" },
  { id: "training-callout", label: "Training Callout", desc: "A card pointing to the training to take" },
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
