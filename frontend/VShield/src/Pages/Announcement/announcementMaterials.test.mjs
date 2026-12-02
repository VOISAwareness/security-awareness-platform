import test from "node:test";
import assert from "node:assert/strict";

import { ANNOUNCEMENT_ELEMENTS, ANNOUNCEMENT_FX, ANNOUNCEMENT_TEMPLATES, announcementElementHtml } from "./announcementMaterials.js";
import { ackLinksIn, announcementProblem } from "../../services/announcementActions.js";

// Nothing a phishing lure or a credential screen would carry.
const LURE = /phishLink|sign in to|verify your|data-action="(landing|submit)"|type="password"|password (has )?expired/i;

test("ten comms templates, each with a button but no On-Click set", () => {
  assert.equal(ANNOUNCEMENT_TEMPLATES.length, 10);
  for (const t of ANNOUNCEMENT_TEMPLATES) {
    assert.ok(t.id.startsWith("ann-"), t.id);
    assert.ok(t.section && t.name, t.id);
    assert.match(t.html, /vshield-custom-btn/, `${t.id} has no button`);
    assert.equal(ackLinksIn(t.html).length, 0, `${t.id} comes with an acknowledgement link`);
    assert.doesNotMatch(t.html, /data-action=|data-url=/, `${t.id} comes with an On-Click`);
    // so it can't go on until the author sets one
    assert.notEqual(announcementProblem(t.html), "", t.id);
    assert.match(t.html, /\{\{userName\}\}/, `${t.id} doesn't greet the person`);
    assert.doesNotMatch(t.html, LURE, t.id);
  }
  assert.equal(new Set(ANNOUNCEMENT_TEMPLATES.map((t) => t.id)).size, ANNOUNCEMENT_TEMPLATES.length);
});

test("the only fx is @UserName, the one announcement-sender fills in", () => {
  assert.deepEqual(ANNOUNCEMENT_FX.map((fx) => fx.label), ["@UserName"]);
});

test("templates of a section sit together, so the menu heads each group once", () => {
  const sections = ANNOUNCEMENT_TEMPLATES.map((t) => t.section).filter((s, i, all) => s !== all[i - 1]);
  assert.equal(new Set(sections).size, sections.length, sections.join(", "));
  assert.deepEqual([...new Set(sections)], ["Security & Compliance", "IT & Operations", "People & Culture", "Leadership", "Events"]);
});

test("every element has its own markup, with the id it is given and no On-Click", () => {
  const footer = announcementElementHtml("contact-footer", "elem-1");
  for (const el of ANNOUNCEMENT_ELEMENTS) {
    const html = announcementElementHtml(el.id, "elem-1");
    assert.match(html, /id="elem-1"/, el.id);
    assert.match(html, /vshield-canvas-item/, el.id);
    assert.doesNotMatch(html, /data-action=|\{\{ackLink\}\}/, `${el.id} arrives with an On-Click`);
    assert.doesNotMatch(html, LURE, el.id);
    if (el.id !== "contact-footer") assert.notEqual(html, footer, `${el.id} falls through to the footer`);
  }
  assert.equal(new Set(ANNOUNCEMENT_ELEMENTS.map((e) => e.id)).size, ANNOUNCEMENT_ELEMENTS.length);
});
