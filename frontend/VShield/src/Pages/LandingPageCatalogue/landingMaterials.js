// Ready-made material for the landing page editor (the Scenario canvas in
// its "landing" mode, Landing Page Catalogue): full-screen "you were phished"
// page templates and elements, moved here from the catalogue's earlier
// editor.
//
// The HTML is flowing markup with canvas-item markers; the editor lays it out
// on the 1280px page (canvasLayout.js). Nothing here carries an On-Click:
// every training button is a plain button, and the author sets its On-Click
// ("Redirect to My Training Page", services/landingActions.js).
// landingMaterials.test.mjs keeps it that way.
//
// Templates are grouped by `section` (the Templates menu heads each group),
// so they stay in section order.

import LandingPageCatalogues from "./LandingPageCatalogues.json";

// The fields the tracking Lambda fills in on a landing page
// (backend/tracking personalize_landing): the person who clicked, and the
// date. It knows no manager or employee id, so those are not offered.
export const LANDING_FX = Object.freeze([
  { label: "@UserName", code: "{{userName}}", desc: "Target user full name" },
  { label: "@UserEmailID", code: "{{email}}", desc: "Target user email address" },
  { label: "@UserDepartment", code: "{{department}}", desc: "Target user department" },
  { label: "@UserCountry", code: "{{country}}", desc: "Target user work location" },
  { label: "@CurrentDate", code: "{{currentDate}}", desc: "The day the page is opened" },
]);

// The earlier editor's buttons pointed here and carried data-action
// "training"; withoutOnClick() takes both off.
const MY_TRAINING_ROUTE = "#";

/** A template or element as the canvas gets it: no On-Click on anything. */
export function withoutOnClick(html) {
  return String(html || "")
    .replace(/\sdata-action="[^"]*"/g, "")
    .replace(/\sdata-url="[^"]*"/g, "")
    .replace(/\starget="_top"/g, "")
    .replace(/href="(?:[^"]*\/my-training|#training)"/g, 'href="#"');
}

export const LANDING_ELEMENTS = [
  {
    id: "oops-hero",
    label: "Oops! Phished Alert Banner",
    desc: "Bold red simulation alert header announcing a phishing test",
  },
  {
    id: "red-flags-box",
    label: "Red Flags Checklist Box",
    desc: "Highlighted breakdown of phishing indicators to spot next time",
  },
  {
    id: "what-happened",
    label: "What Happened & Next Steps",
    desc: "Two-column explanation of the simulation and follow-up actions",
  },
  {
    id: "training-cta",
    label: "Mandatory Training CTA Card",
    desc: "Call-to-action card with button linked directly to My Training",
  },
  {
    id: "simulation-footer",
    label: "Authorized Simulation Footer",
    desc: "InfoSec transparency disclaimer and reassurance notice",
  },
];

const DESIGNED_TEMPLATES = [
  // ── 1. VOIS THEMED #1 ──
  {
    id: "lp-vois-1",
    category: "VOIS",
    name: "VOIS Global Cyber Defense — Full-Screen Phishing Intercept",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#F8FAFC;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOIS Top Bar" style="position:relative;width:100%;background:#0F172A;border-bottom:3px solid #E60000;padding:12px 36px;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box;cursor:move;">' +
      '<div style="display:flex;align-items:center;gap:12px;"><span contenteditable="true" style="font-size:18px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;">_VOIS</span><span style="color:#475569;">|</span><span contenteditable="true" style="font-size:11px;font-weight:700;color:#CBD5E1;text-transform:uppercase;letter-spacing:1px;">Global Cyber Defense</span></div>' +
      '<span contenteditable="true" style="background:rgba(230,0,0,0.2);border:1px solid #E60000;color:#FCA5A5;font-size:10px;font-weight:800;padding:4px 12px;border-radius:9999px;text-transform:uppercase;">Authorized Phishing Simulation</span>' +
      "</div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOIS Hero Banner" style="position:relative;width:100%;background:linear-gradient(135deg,#0F172A 0%,#1E293B 58%,#991B1B 100%);padding:30px 36px;text-align:center;color:#ffffff;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:960px;margin:0 auto;">' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:28px;font-weight:900;color:#ffffff;outline:none;">🎣 Oops! You Just Clicked a Simulated Phish</h1>' +
      '<p contenteditable="true" style="margin:0 auto;max-width:680px;font-size:13.5px;color:#E2E8F0;line-height:1.5;outline:none;">Take a breath, <strong>{{userName}}</strong> — your workstation and _VOIS credentials are completely safe. This simulation was run by _VOIS Global Information Security.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOIS Metrics Band" style="position:relative;width:100%;background:#ffffff;border-bottom:1px solid #E2E8F0;padding:16px 36px;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:1040px;margin:0 auto;display:flex;gap:16px;flex-wrap:wrap;justify-content:center;">' +
      '<div style="flex:1;min-width:190px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;"><div style="font-size:22px;font-weight:900;color:#E60000;" contenteditable="true">91%</div><div style="font-size:11px;color:#475569;font-weight:600;margin-top:2px;" contenteditable="true">of cyber breaches begin with phishing</div></div>' +
      '<div style="flex:1;min-width:190px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;"><div style="font-size:22px;font-weight:900;color:#0F172A;" contenteditable="true">3 Minutes</div><div style="font-size:11px;color:#475569;font-weight:600;margin-top:2px;" contenteditable="true">Quick awareness refresher assigned</div></div>' +
      '<div style="flex:1;min-width:190px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:12px;text-align:center;"><div style="font-size:22px;font-weight:900;color:#16A34A;" contenteditable="true">Zero Risk</div><div style="font-size:11px;color:#475569;font-weight:600;margin-top:2px;" contenteditable="true">No passwords or data were captured</div></div>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOIS Red Flags Section" style="position:relative;width:100%;padding:22px 36px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1040px;margin:0 auto;display:flex;gap:20px;flex-wrap:wrap;">' +
      '<div style="flex:1.2;min-width:280px;background:#FFF1F2;border-left:5px solid #E60000;border-radius:10px;padding:18px 22px;">' +
      '<h3 contenteditable="true" style="margin:0 0 8px 0;font-size:15px;font-weight:900;color:#9F1239;">🚩 Key Red Flags to Spot Next Time</h3>' +
      '<p contenteditable="true" style="margin:0 0 6px 0;font-size:12px;color:#881337;line-height:1.5;"><strong>1. Sender Verification:</strong> Confirm the sender domain belongs to an official _VOIS or Vodafone address.</p>' +
      '<p contenteditable="true" style="margin:0 0 6px 0;font-size:12px;color:#881337;line-height:1.5;"><strong>2. Artificial Urgency:</strong> Attackers pressure you with short deadlines to bypass inspection.</p>' +
      '<p contenteditable="true" style="margin:0;font-size:12px;color:#881337;line-height:1.5;"><strong>3. Hover Before Clicking:</strong> Always preview link destinations before entering credentials.</p>' +
      "</div>" +
      '<div style="flex:1;min-width:260px;background:#ffffff;border:1px solid #E2E8F0;border-radius:10px;padding:18px 22px;display:flex;flex-direction:column;justify-content:space-between;">' +
      '<div><h3 contenteditable="true" style="margin:0 0 8px 0;font-size:15px;font-weight:900;color:#0F172A;">Your Next Step</h3><p contenteditable="true" style="margin:0 0 14px 0;font-size:12px;color:#475569;line-height:1.5;">Complete your short interactive module in <strong>My Training</strong> to learn how to spot and report phishing lures in Outlook.</p></div>' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="VOIS Training CTA" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="position:relative;display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#E60000;color:#ffffff;text-decoration:none;padding:11px 28px;border-radius:8px;font-weight:800;font-size:13px;cursor:pointer;" contenteditable="true">Go to My Training →</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOIS Footer" style="position:relative;width:100%;background:#0F172A;color:#94A3B8;padding:12px 36px;text-align:center;font-size:11px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">© 2026 _VOIS Global Information Security • Authorized Phishing Awareness Simulation • Report suspicious emails via Outlook</p></div>' +
      "</div>",
  },

  // ── 2. VOIS THEMED #2 ──
  {
    id: "lp-vois-2",
    category: "VOIS",
    name: "VOIS Digital Workplace — Full-Screen Security Drill Portal",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#ffffff;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOIS Workplace Header" style="position:relative;width:100%;background:#ffffff;border-bottom:2px solid #E60000;padding:14px 40px;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box;cursor:move;">' +
      '<div><span contenteditable="true" style="font-size:20px;font-weight:900;color:#0F172A;">_VOIS</span><span contenteditable="true" style="font-size:12px;font-weight:700;color:#64748B;margin-left:10px;">Digital Workplace Security Portal</span></div>' +
      '<span contenteditable="true" style="background:#FEE2E2;color:#B91C1C;font-size:10px;font-weight:800;padding:5px 12px;border-radius:6px;text-transform:uppercase;">Simulation Intercepted</span>' +
      "</div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Workplace Split Hero" style="position:relative;width:100%;background:#F8FAFC;border-bottom:1px solid #E2E8F0;padding:30px 40px;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:28px;flex-wrap:wrap;">' +
      '<div style="flex:1.4;min-width:280px;"><span contenteditable="true" style="display:inline-block;background:#E60000;color:#ffffff;font-size:10px;font-weight:800;padding:3px 10px;border-radius:9999px;text-transform:uppercase;margin-bottom:8px;">SECURITY AWARENESS CHECKPOINT</span><h1 contenteditable="true" style="margin:0 0 8px 0;font-size:28px;font-weight:900;color:#0F172A;line-height:1.2;">Wait a Second — That Link Was a Phishing Drill!</h1><p contenteditable="true" style="margin:0;font-size:13.5px;color:#475569;line-height:1.6;">In a real attack, clicking an unverified link could install malware or expose _VOIS client environments. Review our 3-step workplace defense routine below.</p></div>' +
      '<div style="flex:0.7;min-width:210px;background:#ffffff;border:1px solid #E2E8F0;border-radius:12px;padding:18px;text-align:center;box-shadow:0 6px 18px rgba(15,23,42,0.05);"><div style="font-size:32px;margin-bottom:4px;">🛡️</div><div contenteditable="true" style="font-size:14px;font-weight:800;color:#0F172A;">Your Account Is Safe</div><p contenteditable="true" style="margin:4px 0 0 0;font-size:11.5px;color:#64748B;">No data was collected during this simulation.</p></div>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="3-Step Workplace Defense" style="position:relative;width:100%;padding:26px 40px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;display:flex;gap:18px;flex-wrap:wrap;">' +
      '<div style="flex:1;min-width:220px;background:#ffffff;border:1px solid #E2E8F0;border-top:4px solid #E60000;border-radius:10px;padding:18px;"><div style="font-size:20px;margin-bottom:6px;">🔍</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:14.5px;font-weight:800;color:#0F172A;">1. Inspect the Sender</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">Check for subtle typosquatting, external sender cautions, or mismatched reply-to addresses.</p></div>' +
      '<div style="flex:1;min-width:220px;background:#ffffff;border:1px solid #E2E8F0;border-top:4px solid #2563EB;border-radius:10px;padding:18px;"><div style="font-size:20px;margin-bottom:6px;">⏸️</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:14.5px;font-weight:800;color:#0F172A;">2. Pause on Urgency</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">Verify urgent HR, IT, or Payroll requests directly via Microsoft Teams or official bookmarks.</p></div>' +
      '<div style="flex:1;min-width:220px;background:#ffffff;border:1px solid #E2E8F0;border-top:4px solid #16A34A;border-radius:10px;padding:18px;"><div style="font-size:20px;margin-bottom:6px;">📢</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:14.5px;font-weight:800;color:#0F172A;">3. Report Immediately</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">Click the Outlook Report Phishing button so Security Operations can protect all _VOIS colleagues.</p></div>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Workplace Dark CTA Band" style="position:relative;width:100%;background:#0F172A;padding:22px 40px;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap;">' +
      '<div><h3 contenteditable="true" style="margin:0 0 4px 0;font-size:17px;font-weight:900;color:#ffffff;">Complete Your 3-Minute Micro-Learning</h3><p contenteditable="true" style="margin:0;font-size:12.5px;color:#CBD5E1;">Your assigned awareness module is ready on the My Training page.</p></div>' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="Open My Training Button" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#E60000;color:#ffffff;text-decoration:none;padding:11px 28px;border-radius:8px;font-weight:800;font-size:13px;cursor:pointer;" contenteditable="true">Open My Training →</a></div>' +
      "</div></div>" +
      "</div>",
  },

  // ── 3. VOIS THEMED #3 ──
  {
    id: "lp-vois-3",
    category: "VOIS",
    name: "VOIS Threat Defense — Full-Screen Social Engineering Briefing",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#FAF5FF;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOIS Magenta Hero" style="position:relative;width:100%;background:linear-gradient(120deg,#3B0764 0%,#990099 55%,#E60000 100%);padding:34px 36px;text-align:center;color:#ffffff;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:920px;margin:0 auto;">' +
      '<span contenteditable="true" style="display:inline-block;background:rgba(255,255,255,0.18);padding:4px 12px;border-radius:9999px;font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase;margin-bottom:10px;">_VOIS THREAT DEFENSE BRIEFING</span>' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:28px;font-weight:900;color:#ffffff;outline:none;">_VOIS Phishing Simulation Caught You!</h1>' +
      '<p contenteditable="true" style="margin:0 auto;max-width:680px;font-size:13.5px;color:#F3E8FF;line-height:1.5;">Every simulation click is a safe opportunity to sharpen your instincts. Here is how social engineering lures trick busy professionals.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Social Engineering Anatomy Grid" style="position:relative;width:100%;padding:26px 36px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;">' +
      '<div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:20px;">' +
      '<div style="flex:1;min-width:230px;background:#ffffff;border:1px solid #E9D5FF;border-radius:12px;padding:18px;"><div style="font-size:20px;margin-bottom:6px;">🎭</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:14.5px;font-weight:800;color:#581C87;">Authority Impersonation</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#475569;line-height:1.5;">Attackers pose as IT Helpdesk, HR Benefits, or Leadership to lower your guard.</p></div>' +
      '<div style="flex:1;min-width:230px;background:#ffffff;border:1px solid #E9D5FF;border-radius:12px;padding:18px;"><div style="font-size:20px;margin-bottom:6px;">⏳</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:14.5px;font-weight:800;color:#581C87;">Fear &amp; Scarcity</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#475569;line-height:1.5;">Threats of account lockout or overdue compliance push you to click without checking.</p></div>' +
      '<div style="flex:1;min-width:230px;background:#ffffff;border:1px solid #E9D5FF;border-radius:12px;padding:18px;"><div style="font-size:20px;margin-bottom:6px;">🔗</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:14.5px;font-weight:800;color:#581C87;">Cloned Login Portals</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#475569;line-height:1.5;">Links route to lookalike SSO pages designed to steal corporate passwords.</p></div>' +
      "</div>" +
      '<div style="background:#ffffff;border:1px solid #E9D5FF;border-radius:12px;padding:20px;text-align:center;">' +
      '<h3 contenteditable="true" style="margin:0 0 6px 0;font-size:16px;font-weight:900;color:#3B0764;">Ready to Strengthen Your Cyber Reflexes?</h3>' +
      '<p contenteditable="true" style="margin:0 0 14px 0;font-size:12.5px;color:#64748B;">No personal information was saved. Launch your quick _VOIS awareness refresher below.</p>' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="VOIS Refresher Button" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#990099;color:#ffffff;text-decoration:none;padding:11px 32px;border-radius:9999px;font-weight:800;font-size:13px;cursor:pointer;" contenteditable="true">Start _VOIS Awareness Training</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOIS Briefing Footer" style="position:relative;width:100%;background:#3B0764;color:#E9D5FF;padding:12px 36px;text-align:center;font-size:11px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">_VOIS Threat Defense &amp; Security Culture • Authorized Simulation Environment</p></div>' +
      "</div>",
  },

  // ── 4. VODAFONE DARK THEMED ──
  {
    id: "lp-vodafone-dark",
    category: "Vodafone Dark",
    name: "Vodafone Cyber Defense — Full-Screen Dark Mode Alert",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#090B10;color:#F8FAFC;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Vodafone Dark Navbar" style="position:relative;width:100%;background:#11141C;border-bottom:2px solid #E60000;padding:14px 40px;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box;cursor:move;">' +
      '<div style="display:flex;align-items:center;gap:10px;"><span style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:#E60000;color:#ffffff;font-weight:900;font-size:14px;">V</span><span contenteditable="true" style="font-size:14px;font-weight:900;color:#ffffff;letter-spacing:0.6px;">VODAFONE GROUP CYBER DEFENSE</span></div>' +
      '<span contenteditable="true" style="background:rgba(230,0,0,0.18);border:1px solid rgba(230,0,0,0.5);color:#FCA5A5;font-size:10px;font-weight:800;padding:4px 12px;border-radius:9999px;text-transform:uppercase;">SIMULATION INTERCEPTED</span>' +
      "</div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Vodafone Dark Hero" style="position:relative;width:100%;background:radial-gradient(circle at top center,rgba(230,0,0,0.22) 0%,#090B10 70%);padding:34px 40px 22px 40px;text-align:center;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:900px;margin:0 auto;">' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:30px;font-weight:900;color:#ffffff;outline:none;">Oops! You Interacted With a Simulated Phish</h1>' +
      '<p contenteditable="true" style="margin:0 auto;max-width:680px;font-size:13.5px;color:#94A3B8;line-height:1.6;">Your device and Vodafone identity remain completely secure. This controlled simulation helps protect our global network against real adversaries.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Vodafone Dark Content Band" style="position:relative;width:100%;padding:16px 40px 26px 40px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;">' +
      '<div style="background:#121620;border:1px solid #252B3B;border-left:4px solid #E60000;border-radius:12px;padding:18px 22px;margin-bottom:18px;">' +
      '<h3 contenteditable="true" style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:#F87171;">⚠️ Threat Indicators to Watch For Next Time</h3>' +
      '<div style="display:flex;gap:16px;flex-wrap:wrap;">' +
      '<div style="flex:1;min-width:210px;"><p contenteditable="true" style="margin:0;font-size:12px;color:#CBD5E1;line-height:1.5;"><strong>• Spoofed Domains:</strong> External senders impersonating internal Vodafone teams.</p></div>' +
      '<div style="flex:1;min-width:210px;"><p contenteditable="true" style="margin:0;font-size:12px;color:#CBD5E1;line-height:1.5;"><strong>• Urgent Pressure:</strong> Demands for immediate password sync or verification.</p></div>' +
      '<div style="flex:1;min-width:210px;"><p contenteditable="true" style="margin:0;font-size:12px;color:#CBD5E1;line-height:1.5;"><strong>• Unverified URLs:</strong> Links routing outside trusted corporate domains.</p></div>' +
      "</div></div>" +
      '<div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:22px;">' +
      '<div style="flex:1;min-width:260px;background:#121620;border:1px solid #252B3B;border-radius:10px;padding:16px;"><h4 contenteditable="true" style="margin:0 0 4px 0;font-size:13.5px;font-weight:800;color:#ffffff;">Zero Impact Guarantee</h4><p contenteditable="true" style="margin:0;font-size:12px;color:#94A3B8;line-height:1.5;">Hosted safely inside Vodafone Cyber Defense infrastructure. Zero credentials were stored.</p></div>' +
      '<div style="flex:1;min-width:260px;background:#121620;border:1px solid #252B3B;border-radius:10px;padding:16px;"><h4 contenteditable="true" style="margin:0 0 4px 0;font-size:13.5px;font-weight:800;color:#ffffff;">Mandatory Follow-Up</h4><p contenteditable="true" style="margin:0;font-size:12px;color:#94A3B8;line-height:1.5;">Complete your assigned 3-minute awareness lesson in My Training to close out this event.</p></div>' +
      "</div>" +
      '<div style="text-align:center;">' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="Vodafone Dark CTA" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#E60000;color:#ffffff;text-decoration:none;padding:12px 34px;border-radius:8px;font-weight:800;font-size:13.5px;box-shadow:0 0 20px rgba(230,0,0,0.4);cursor:pointer;" contenteditable="true">Go to My Training Portal</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Vodafone Dark Footer" style="position:relative;width:100%;background:#06080C;border-top:1px solid #1E2433;color:#64748B;padding:12px 40px;text-align:center;font-size:11px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">© 2026 Vodafone Group Plc • Global Cyber Defense Operations • Always report suspicious emails in Outlook</p></div>' +
      "</div>",
  },

  // ── 5. VODAFONE SCARLET RED THEMED ──
  {
    id: "lp-vodafone-scarlet",
    category: "Vodafone Scarlet Red",
    name: "Vodafone Group Security — Full-Screen Scarlet Red Alert",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#ffffff;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Scarlet Full-Bleed Hero" style="position:relative;width:100%;background:linear-gradient(135deg,#E60000 0%,#B91C1C 100%);padding:36px 36px;text-align:center;color:#ffffff;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:920px;margin:0 auto;">' +
      '<div style="display:inline-flex;align-items:center;justify-content:center;width:52px;height:52px;border-radius:50%;background:#ffffff;color:#E60000;font-size:26px;font-weight:900;margin-bottom:10px;box-shadow:0 6px 16px rgba(0,0,0,0.2);">!</div>' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:32px;font-weight:900;color:#ffffff;outline:none;">Oops! You\'ve Been Phished!</h1>' +
      '<p contenteditable="true" style="margin:0 auto;max-width:680px;font-size:14px;color:#FEE2E2;line-height:1.5;">Don\'t panic — this was an official Vodafone Security Awareness phishing simulation designed to help protect you and our customers.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Scarlet Warning Strip" style="position:relative;width:100%;background:#FEF2F2;border-bottom:1px solid #FECACA;padding:12px 36px;text-align:center;box-sizing:border-box;cursor:move;">' +
      '<p contenteditable="true" style="margin:0;font-size:13px;font-weight:800;color:#991B1B;">Had this been a real attack, your Vodafone SSO credentials or confidential business data could have been compromised.</p>' +
      "</div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="4 Golden Rules Grid" style="position:relative;width:100%;padding:26px 36px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;">' +
      '<h2 contenteditable="true" style="margin:0 0 16px 0;text-align:center;font-size:18px;font-weight:900;color:#0F172A;">4 Golden Rules to Stop Phishing at Vodafone</h2>' +
      '<div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:24px;">' +
      '<div style="flex:1;min-width:200px;background:#ffffff;border:1px solid #E2E8F0;border-left:4px solid #E60000;border-radius:10px;padding:16px;"><h4 contenteditable="true" style="margin:0 0 4px 0;font-size:13.5px;font-weight:800;color:#0F172A;">1. Check the Sender</h4><p contenteditable="true" style="margin:0;font-size:12px;color:#475569;line-height:1.5;">Look past the display name and inspect the actual sender domain.</p></div>' +
      '<div style="flex:1;min-width:200px;background:#ffffff;border:1px solid #E2E8F0;border-left:4px solid #E60000;border-radius:10px;padding:16px;"><h4 contenteditable="true" style="margin:0 0 4px 0;font-size:13.5px;font-weight:800;color:#0F172A;">2. Hover Before Clicking</h4><p contenteditable="true" style="margin:0;font-size:12px;color:#475569;line-height:1.5;">Preview URLs before opening links or downloading files.</p></div>' +
      '<div style="flex:1;min-width:200px;background:#ffffff;border:1px solid #E2E8F0;border-left:4px solid #E60000;border-radius:10px;padding:16px;"><h4 contenteditable="true" style="margin:0 0 4px 0;font-size:13.5px;font-weight:800;color:#0F172A;">3. Guard Your MFA</h4><p contenteditable="true" style="margin:0;font-size:12px;color:#475569;line-height:1.5;">Never approve unexpected two-factor notifications.</p></div>' +
      '<div style="flex:1;min-width:200px;background:#ffffff;border:1px solid #E2E8F0;border-left:4px solid #E60000;border-radius:10px;padding:16px;"><h4 contenteditable="true" style="margin:0 0 4px 0;font-size:13.5px;font-weight:800;color:#0F172A;">4. Report Fast</h4><p contenteditable="true" style="margin:0;font-size:12px;color:#475569;line-height:1.5;">Click "Report Phishing" in Outlook — even if unsure.</p></div>' +
      "</div>" +
      '<div style="text-align:center;">' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="Scarlet Training Button" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#E60000;color:#ffffff;text-decoration:none;padding:12px 36px;border-radius:9999px;font-weight:900;font-size:14px;box-shadow:0 6px 16px rgba(230,0,0,0.28);cursor:pointer;" contenteditable="true">Complete My Training Now</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Scarlet Footer" style="position:relative;width:100%;background:#111827;color:#9CA3AF;padding:12px 36px;text-align:center;font-size:11px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">Vodafone Group Information Security • Together We Stay Cyber Safe</p></div>' +
      "</div>",
  },

  // ── 6. VOISSHIELD THEMED #1 ──
  {
    id: "lp-voisshield-1",
    category: "VOISShield",
    name: "VOISShield Active Defense — Full-Screen Threat Intercept",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#0B1120;color:#F8FAFC;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOISShield Top Bar" style="position:relative;width:100%;background:#020617;border-bottom:2px solid #EF4444;padding:14px 40px;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box;cursor:move;">' +
      '<span contenteditable="true" style="font-size:15px;font-weight:900;color:#ffffff;letter-spacing:1px;">🛡️ VOISSHIELD DEFENSE ENGINE</span>' +
      '<span contenteditable="true" style="background:#16A34A;color:#ffffff;font-size:10px;font-weight:800;padding:4px 12px;border-radius:9999px;text-transform:uppercase;">SAFE SIMULATION</span>' +
      "</div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOISShield Hero" style="position:relative;width:100%;background:linear-gradient(135deg,#020617 0%,#1E1B4B 55%,#7F1D1D 100%);padding:34px 40px;text-align:center;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:920px;margin:0 auto;">' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:30px;font-weight:900;color:#ffffff;outline:none;">VOISShield Intercepted This Phishing Simulation</h1>' +
      '<p contenteditable="true" style="margin:0 auto;max-width:680px;font-size:13.5px;color:#CBD5E1;line-height:1.6;">You clicked a simulated threat link generated by the VOISShield Cyber Awareness platform. No harm occurred — let\'s turn this click into a quick defense upgrade.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOISShield Telemetry & Guide" style="position:relative;width:100%;padding:24px 40px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;">' +
      '<div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:18px;">' +
      '<div style="flex:1;min-width:200px;background:#1E293B;border:1px solid #334155;border-radius:10px;padding:14px;"><span style="font-size:10px;font-weight:800;color:#38BDF8;text-transform:uppercase;">Simulation Status</span><div style="font-size:15px;font-weight:800;color:#ffffff;margin-top:4px;" contenteditable="true">Link Click Logged</div></div>' +
      '<div style="flex:1;min-width:200px;background:#1E293B;border:1px solid #334155;border-radius:10px;padding:14px;"><span style="font-size:10px;font-weight:800;color:#4ADE80;text-transform:uppercase;">Data Exposure</span><div style="font-size:15px;font-weight:800;color:#ffffff;margin-top:4px;" contenteditable="true">None (Safe Drill)</div></div>' +
      '<div style="flex:1;min-width:200px;background:#1E293B;border:1px solid #334155;border-radius:10px;padding:14px;"><span style="font-size:10px;font-weight:800;color:#FBBF24;text-transform:uppercase;">Assigned Action</span><div style="font-size:15px;font-weight:800;color:#ffffff;margin-top:4px;" contenteditable="true">My Training Refresher</div></div>' +
      "</div>" +
      '<div style="background:#1E293B;border-left:5px solid #38BDF8;border-radius:10px;padding:18px 22px;margin-bottom:22px;">' +
      '<h3 contenteditable="true" style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:#38BDF8;">How to Spot This Lure in the Wild</h3>' +
      '<p contenteditable="true" style="margin:0 0 5px 0;font-size:12.5px;color:#E2E8F0;line-height:1.5;">1. Check the sender address carefully — attackers spoof trusted internal brand names.</p>' +
      '<p contenteditable="true" style="margin:0 0 5px 0;font-size:12.5px;color:#E2E8F0;line-height:1.5;">2. Question unexpected password resets, payroll attachments, or urgent IT patch links.</p>' +
      '<p contenteditable="true" style="margin:0;font-size:12.5px;color:#E2E8F0;line-height:1.5;">3. Use the Outlook Report Phishing button to notify VOISShield SOC in one click.</p>' +
      "</div>" +
      '<div style="text-align:center;">' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="VOISShield CTA" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#EF4444;color:#ffffff;text-decoration:none;padding:12px 34px;border-radius:8px;font-weight:800;font-size:13.5px;cursor:pointer;" contenteditable="true">Proceed to My Training</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOISShield Footer" style="position:relative;width:100%;background:#020617;border-top:1px solid #1E293B;color:#94A3B8;padding:12px 40px;text-align:center;font-size:11px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">Powered by VOISShield Security Awareness Platform • Authorized Phishing Resilience Exercise</p></div>' +
      "</div>",
  },

  // ── 7. VOISSHIELD THEMED #2 ──
  {
    id: "lp-voisshield-2",
    category: "VOISShield",
    name: "VOISShield Awareness Hub — Full-Screen Remediation Portal",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#F8FAFC;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOISShield Hub Header" style="position:relative;width:100%;background:#ffffff;border-bottom:1px solid #E2E8F0;padding:14px 40px;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box;cursor:move;">' +
      '<div style="display:flex;align-items:center;gap:10px;"><span style="display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:8px;background:#E60000;color:#ffffff;font-size:16px;">🛡️</span><div><div contenteditable="true" style="font-size:15px;font-weight:900;color:#0F172A;">VOISShield Awareness Hub</div><div contenteditable="true" style="font-size:10px;color:#64748B;">Human Risk Management &amp; Simulation</div></div></div>' +
      '<span contenteditable="true" style="background:#FEF3C7;color:#92400E;border:1px solid #FDE68A;font-size:10px;font-weight:800;padding:4px 12px;border-radius:6px;">ACTION REQUIRED</span>' +
      "</div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Hub Remediation Hero" style="position:relative;width:100%;background:#ffffff;border-bottom:1px solid #E2E8F0;padding:28px 40px;text-align:center;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:860px;margin:0 auto;">' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:28px;font-weight:900;color:#0F172A;outline:none;">Oops, {{userName}} — You Fell for a Simulated Phish!</h1>' +
      '<p contenteditable="true" style="margin:0;font-size:13.5px;color:#475569;line-height:1.6;">This phishing simulation was delivered via VOISShield to help you recognize modern social engineering tactics in a zero-risk environment.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Do and Dont Full Band" style="position:relative;width:100%;padding:26px 40px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;">' +
      '<div style="display:flex;gap:20px;flex-wrap:wrap;margin-bottom:24px;">' +
      '<div style="flex:1;min-width:260px;background:#FEF2F2;border:1px solid #FECACA;border-radius:12px;padding:20px;"><h3 contenteditable="true" style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:#991B1B;">❌ Avoid Doing This</h3><p contenteditable="true" style="margin:0 0 6px 0;font-size:12.5px;color:#7F1D1D;line-height:1.5;">• Clicking urgent links without hovering to inspect the real URL</p><p contenteditable="true" style="margin:0 0 6px 0;font-size:12.5px;color:#7F1D1D;line-height:1.5;">• Entering corporate passwords on unexpected login prompts</p><p contenteditable="true" style="margin:0;font-size:12.5px;color:#7F1D1D;line-height:1.5;">• Opening unexpected attachments from external senders</p></div>' +
      '<div style="flex:1;min-width:260px;background:#F0FDF4;border:1px solid #BBF7D0;border-radius:12px;padding:20px;"><h3 contenteditable="true" style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:#166534;">✅ Always Do This</h3><p contenteditable="true" style="margin:0 0 6px 0;font-size:12.5px;color:#14532D;line-height:1.5;">• Verify unusual requests through Teams or an independent call</p><p contenteditable="true" style="margin:0 0 6px 0;font-size:12.5px;color:#14532D;line-height:1.5;">• Navigate to corporate portals using your own saved bookmarks</p><p contenteditable="true" style="margin:0;font-size:12.5px;color:#14532D;line-height:1.5;">• Report suspicious messages immediately using Outlook</p></div>' +
      "</div>" +
      '<div style="text-align:center;">' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="VOISShield Hub CTA" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#0F172A;color:#ffffff;text-decoration:none;padding:12px 32px;border-radius:8px;font-weight:800;font-size:13.5px;cursor:pointer;" contenteditable="true">Launch My Training Dashboard</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="VOISShield Hub Footer" style="position:relative;width:100%;background:#ffffff;border-top:1px solid #E2E8F0;color:#64748B;padding:12px 40px;text-align:center;font-size:11px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">VOISShield Security Awareness • Building a Human Firewall Together</p></div>' +
      "</div>",
  },

  // ── 8. NORMAL THEMED #1 ──
  {
    id: "lp-normal-1",
    category: "General",
    name: "Modern Enterprise — Full-Screen Oops! Simulated Phish",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#ffffff;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Modern Blue Hero" style="position:relative;width:100%;background:linear-gradient(135deg,#1E3A8A 0%,#2563EB 100%);padding:40px 40px;text-align:center;color:#ffffff;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:880px;margin:0 auto;">' +
      '<div style="font-size:36px;margin-bottom:8px;">🎣</div>' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:30px;font-weight:900;color:#ffffff;outline:none;">Oops! You Clicked a Simulated Phishing Link</h1>' +
      '<p contenteditable="true" style="margin:0 auto;max-width:660px;font-size:14px;color:#DBEAFE;line-height:1.6;">Good news: this was only a security training exercise. No malware was downloaded and your corporate account remains completely safe.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Modern Awareness Content" style="position:relative;width:100%;padding:32px 40px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1040px;margin:0 auto;">' +
      '<div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:24px 28px;margin-bottom:24px;">' +
      '<h3 contenteditable="true" style="margin:0 0 8px 0;font-size:16px;font-weight:800;color:#0F172A;">Why We Run Phishing Simulations</h3>' +
      '<p contenteditable="true" style="margin:0 0 10px 0;font-size:13px;color:#475569;line-height:1.6;">Cybercriminals craft convincing emails every day to trick employees into revealing passwords or opening infected documents. Practicing in a safe environment is the fastest way to build lasting awareness.</p>' +
      '<p contenteditable="true" style="margin:0;font-size:13px;color:#475569;line-height:1.6;"><strong>Quick Tip:</strong> Always check the full email address, hover over links, and verify unexpected requests with the sender directly.</p>' +
      "</div>" +
      '<div style="text-align:center;">' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="Modern Training CTA" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#2563EB;color:#ffffff;text-decoration:none;padding:12px 34px;border-radius:8px;font-weight:800;font-size:13.5px;cursor:pointer;" contenteditable="true">Go to My Training Page</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Modern Footer" style="position:relative;width:100%;background:#F8FAFC;border-top:1px solid #E2E8F0;color:#64748B;padding:14px 40px;text-align:center;font-size:11.5px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">Information Security Awareness Team • Safe Phishing Simulation Page</p></div>' +
      "</div>",
  },

  // ── 9. NORMAL THEMED #2 ──
  {
    id: "lp-normal-2",
    category: "General",
    name: "Executive Caution Checkpoint — Full-Screen Amber Alert",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#FFFBEB;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Amber Caution Hero" style="position:relative;width:100%;background:linear-gradient(135deg,#B45309 0%,#F59E0B 100%);padding:36px 40px;text-align:center;color:#ffffff;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:900px;margin:0 auto;">' +
      '<span contenteditable="true" style="display:inline-block;background:rgba(0,0,0,0.22);color:#ffffff;font-size:10px;font-weight:800;padding:4px 12px;border-radius:6px;text-transform:uppercase;margin-bottom:10px;">SECURITY AWARENESS CHECKPOINT</span>' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:30px;font-weight:900;color:#ffffff;outline:none;">Hold On! That Email Was a Phishing Test</h1>' +
      '<p contenteditable="true" style="margin:0 auto;max-width:680px;font-size:14px;color:#FEF3C7;line-height:1.5;">In a real-world attack, this click could have exposed sensitive company files or corporate logins. Review the breakdown below.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Executive Action Grid" style="position:relative;width:100%;padding:28px 40px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1040px;margin:0 auto;">' +
      '<div style="display:flex;gap:20px;flex-wrap:wrap;margin-bottom:26px;">' +
      '<div style="flex:1;min-width:260px;background:#ffffff;border:1px solid #FDE68A;border-top:4px solid #D97706;border-radius:12px;padding:20px;"><h3 contenteditable="true" style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:#92400E;">🚩 Missed Red Flags</h3><p contenteditable="true" style="margin:0;font-size:12.5px;color:#78350F;line-height:1.7;">• Unverified external sender address<br/>• Sense of urgency or threat of suspension<br/>• Unexpected login or document link</p></div>' +
      '<div style="flex:1;min-width:260px;background:#ffffff;border:1px solid #E2E8F0;border-top:4px solid #0F172A;border-radius:12px;padding:20px;"><h3 contenteditable="true" style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:#0F172A;">📋 Your Action Plan</h3><p contenteditable="true" style="margin:0;font-size:12.5px;color:#475569;line-height:1.7;">1. Complete your short training module<br/>2. Always hover over links before clicking<br/>3. Report suspicious emails right away</p></div>' +
      "</div>" +
      '<div style="text-align:center;">' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="Amber Training CTA" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#D97706;color:#ffffff;text-decoration:none;padding:12px 34px;border-radius:9999px;font-weight:800;font-size:13.5px;cursor:pointer;" contenteditable="true">Complete My Training Module</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Amber Footer" style="position:relative;width:100%;background:#ffffff;border-top:1px solid #FDE68A;color:#92400E;padding:12px 40px;text-align:center;font-size:11px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">Authorized Security Awareness Exercise • No credentials were collected or stored.</p></div>' +
      "</div>",
  },

  // ── 10. NORMAL THEMED #3 ──
  {
    id: "lp-normal-3",
    category: "General",
    name: "Stop, Think & Protect — Full-Screen Awareness Landing Page",
    html:
      '<div style="width:100%;min-height:560px;margin:0;padding:0;background:#F8FAFC;font-family:\'Segoe UI\',Arial,sans-serif;box-sizing:border-box;display:flex;flex-direction:column;">' +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Emerald Full-Bleed Hero" style="position:relative;width:100%;background:linear-gradient(135deg,#064E3B 0%,#059669 100%);padding:38px 40px;text-align:center;color:#ffffff;box-sizing:border-box;cursor:move;">' +
      '<div style="max-width:900px;margin:0 auto;">' +
      '<span contenteditable="true" style="display:inline-block;background:rgba(255,255,255,0.18);color:#ECFDF5;font-size:10px;font-weight:800;padding:4px 12px;border-radius:9999px;text-transform:uppercase;margin-bottom:10px;">STOP • THINK • PROTECT</span>' +
      '<h1 contenteditable="true" style="margin:0 0 8px 0;font-size:30px;font-weight:900;color:#ffffff;outline:none;">You\'ve Been Caught in a Security Drill!</h1>' +
      '<p contenteditable="true" style="margin:0 auto;max-width:660px;font-size:14px;color:#D1FAE5;line-height:1.6;">Don\'t worry — this simulation is here to help you stay one step ahead of real cyber threats every single day.</p>' +
      "</div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Stop Think Protect Pillars" style="position:relative;width:100%;padding:28px 40px;box-sizing:border-box;flex:1;cursor:move;">' +
      '<div style="max-width:1060px;margin:0 auto;">' +
      '<div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:26px;">' +
      '<div style="flex:1;min-width:220px;background:#ffffff;border:1px solid #E2E8F0;border-radius:12px;padding:20px;text-align:center;box-shadow:0 4px 14px rgba(15,23,42,0.04);"><div style="font-size:26px;margin-bottom:6px;">🛑</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:15px;font-weight:900;color:#0F172A;">STOP</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">Take 5 seconds before clicking links or opening files in unexpected emails.</p></div>' +
      '<div style="flex:1;min-width:220px;background:#ffffff;border:1px solid #E2E8F0;border-radius:12px;padding:20px;text-align:center;box-shadow:0 4px 14px rgba(15,23,42,0.04);"><div style="font-size:26px;margin-bottom:6px;">🧠</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:15px;font-weight:900;color:#0F172A;">THINK</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">Does the sender address match? Is the urgency realistic? Does the URL look right?</p></div>' +
      '<div style="flex:1;min-width:220px;background:#ffffff;border:1px solid #E2E8F0;border-radius:12px;padding:20px;text-align:center;box-shadow:0 4px 14px rgba(15,23,42,0.04);"><div style="font-size:26px;margin-bottom:6px;">🔒</div><h3 contenteditable="true" style="margin:0 0 6px 0;font-size:15px;font-weight:900;color:#0F172A;">PROTECT</h3><p contenteditable="true" style="margin:0;font-size:12px;color:#64748B;line-height:1.5;">Report suspicious emails immediately so Security Operations can block the threat.</p></div>' +
      "</div>" +
      '<div style="text-align:center;">' +
      '<div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-item-name="Checkpoint Training CTA" data-action="training" data-url="' +
      MY_TRAINING_ROUTE +
      '" style="display:inline-block;cursor:move;"><a href="' +
      MY_TRAINING_ROUTE +
      '" target="_top" onclick="return false;" style="display:inline-block;background-color:#059669;color:#ffffff;text-decoration:none;padding:12px 34px;border-radius:8px;font-weight:800;font-size:13.5px;cursor:pointer;" contenteditable="true">Open My Training Refresher</a></div>' +
      "</div></div></div>" +
      '<div class="vshield-canvas-item" data-type="element" data-item-name="Checkpoint Footer" style="position:relative;width:100%;background:#064E3B;color:#A7F3D0;padding:12px 40px;text-align:center;font-size:11.5px;box-sizing:border-box;cursor:move;"><p contenteditable="true" style="margin:0;">Security Awareness Program • Safe Training Simulation • Thank you for staying vigilant</p></div>' +
      "</div>",
  },
];

// The bundled sample catalogue pages, after the designed ones.
const SAMPLE_PAGES = (LandingPageCatalogues?.landingPages || [])
  .map((item) => ({
    id: item.LandingPageID || item.landingPageId || item.id,
    category: "Catalogue samples",
    name: item.LandingPageName || item.landingPageName || item.name || "Landing Page Template",
    html: item.LandingPageContent || item.landingPageContent || item.content || item.html || "",
  }))
  .filter((t) => t.id && t.html && !DESIGNED_TEMPLATES.some((d) => d.name === t.name));

export const LANDING_TEMPLATES = [...DESIGNED_TEMPLATES, ...SAMPLE_PAGES].map((t) => ({
  id: t.id,
  name: t.name,
  section: t.category,
  html: withoutOnClick(t.html),
}));

/** An element's HTML, with this id; no On-Click. */
export function landingElementHtml(elementId, elemId) {
  const LABELS = Object.fromEntries(LANDING_ELEMENTS.map((e) => [e.id, e.label]));
  const itemName = LABELS[elementId] || "Landing page element";
  let elemHtml;
  switch (elementId) {
    case "oops-hero":
      elemHtml =
        '<div id="' +
        elemId +
        '" class="vshield-canvas-item" data-type="card" data-item-name="' +
        itemName +
        '" style="position: relative; display: block; width: 100%; padding: 28px 32px; background-color: #E60000; margin: 0; font-family: sans-serif; text-align: center; cursor: move; box-shadow: none; box-sizing: border-box;"><h2 contenteditable="true" style="outline: none; margin: 0; font-size: 24px; font-weight: 900; color: #FFFFFF;">Oops! You\'ve Been Phished!</h2><p contenteditable="true" style="outline: none; margin: 6px 0 0 0; font-size: 13px; color: #FEE2E2;">Relax — this was a safe phishing simulation run by Information Security.</p></div>';
      break;
    case "red-flags-box":
      elemHtml =
        '<div id="' +
        elemId +
        '" class="vshield-canvas-item" data-type="card" data-item-name="' +
        itemName +
        '" style="position: relative; display: block; width: 100%; padding: 20px 24px; background-color: #FFF1F2; border-left: 5px solid #E11D48; margin: 0; font-family: sans-serif; cursor: move; box-shadow: none; box-sizing: border-box;"><h4 contenteditable="true" style="outline: none; margin: 0 0 8px 0; font-size: 14.5px; font-weight: 800; color: #9F1239;">🚩 Phishing Red Flags You Missed</h4><p contenteditable="true" style="outline: none; margin: 0 0 4px 0; font-size: 12.5px; color: #881337;">• Look closely at the sender\'s address and external domain.</p><p contenteditable="true" style="outline: none; margin: 0 0 4px 0; font-size: 12.5px; color: #881337;">• Be cautious of artificial urgency or threats of account lockout.</p><p contenteditable="true" style="outline: none; margin: 0; font-size: 12.5px; color: #881337;">• Hover over buttons and links before clicking to inspect the real URL.</p></div>';
      break;
    case "what-happened":
      elemHtml =
        '<div id="' +
        elemId +
        '" class="vshield-canvas-item" data-type="card" data-item-name="' +
        itemName +
        '" style="position: relative; display: flex; gap: 18px; flex-wrap: wrap; width: 100%; padding: 16px 24px; margin: 0; font-family: sans-serif; cursor: move; box-shadow: none; box-sizing: border-box;"><div style="flex: 1; min-width: 240px; background-color: #F8FAFC; padding: 18px; border-radius: 10px; border: 1px solid #E2E8F0;"><h4 contenteditable="true" style="outline: none; margin: 0 0 6px 0; font-size: 14px; font-weight: 800; color: #0F172A;">What Happened?</h4><p contenteditable="true" style="outline: none; margin: 0; font-size: 12.5px; color: #475569; line-height: 1.5;">You interacted with a simulated phishing campaign designed to strengthen organizational resilience against cyber threats.</p></div><div style="flex: 1; min-width: 240px; background-color: #F8FAFC; padding: 18px; border-radius: 10px; border: 1px solid #E2E8F0;"><h4 contenteditable="true" style="outline: none; margin: 0 0 6px 0; font-size: 14px; font-weight: 800; color: #0F172A;">What Should I Do Next?</h4><p contenteditable="true" style="outline: none; margin: 0; font-size: 12.5px; color: #475569; line-height: 1.5;">Complete your short assigned awareness module on the My Training page to learn how to spot and report similar lures.</p></div></div>';
      break;
    case "training-cta":
      elemHtml =
        '<div id="' +
        elemId +
        '" class="vshield-canvas-item" data-type="card" data-item-name="' +
        itemName +
        '" style="position: relative; display: block; width: 100%; padding: 20px 24px; background-color: #F0F9FF; border-top: 1px solid #BAE6FD; border-bottom: 1px solid #BAE6FD; margin: 0; font-family: sans-serif; cursor: move; box-shadow: none; box-sizing: border-box;"><div style="display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;"><div style="flex: 1; min-width: 220px;"><h4 contenteditable="true" style="outline: none; margin: 0 0 4px 0; font-size: 14.5px; font-weight: 800; color: #0369A1;">Assigned Security Awareness Training</h4><p contenteditable="true" style="outline: none; margin: 0; font-size: 12.5px; color: #0C4A6E;">A quick 3-minute micro-learning module has been assigned to your profile.</p></div><div class="vshield-canvas-item vshield-custom-btn" data-type="button" data-action="training" data-url="' +
        MY_TRAINING_ROUTE +
        '" style="cursor: move;"><a href="' +
        MY_TRAINING_ROUTE +
        '" target="_top" onclick="return false;" style="background-color: #E60000; color: #FFFFFF; text-decoration: none; padding: 10px 24px; border-radius: 6px; font-size: 12.5px; font-weight: 800; white-space: nowrap; display: inline-block; cursor: pointer;" contenteditable="true">Go to My Training</a></div></div></div>';
      break;
    case "simulation-footer":
    default:
      elemHtml =
        '<div id="' +
        elemId +
        '" class="vshield-canvas-item" data-type="card" data-item-name="' +
        itemName +
        '" style="position: relative; display: block; width: 100%; padding: 18px 24px; background-color: #F8FAFC; border-top: 1px solid #E2E8F0; margin: 0; font-family: sans-serif; text-align: center; cursor: move; box-shadow: none; box-sizing: border-box;"><p contenteditable="true" style="outline: none; margin: 0; font-size: 11px; color: #64748B; line-height: 1.5;">This page is part of an authorized VShield Phishing Awareness Simulation. No sensitive credentials were captured or stored.</p></div>';
      break;
  }
  return withoutOnClick(elemHtml);
}
