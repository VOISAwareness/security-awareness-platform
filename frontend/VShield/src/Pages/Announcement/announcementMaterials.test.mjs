import test from "node:test";
import assert from "node:assert/strict";

import { ANNOUNCEMENT_ELEMENTS, ANNOUNCEMENT_TEMPLATES, announcementElementHtml } from "./announcementMaterials.js";
import { ackLinksIn } from "../../services/announcementActions.js";

// Nothing a phishing lure or a credential screen would carry.
const LURE = /phishLink|sign in to|verify your|data-action="(landing|submit)"|type="password"|password (has )?expired/i;

test("the templates are communications, each with an acknowledgement On-Click", () => {
  assert.ok(ANNOUNCEMENT_TEMPLATES.length >= 12);
  for (const t of ANNOUNCEMENT_TEMPLATES) {
    assert.ok(t.id.startsWith("ann-"), t.id);
    assert.ok(t.section && t.name, t.id);
    assert.ok(ackLinksIn(t.html).length >= 1, `${t.id} has no {{ackLink}} button`);
    assert.match(t.html, /data-action="ack"/, t.id);
    assert.doesNotMatch(t.html, LURE, t.id);
  }
  assert.equal(new Set(ANNOUNCEMENT_TEMPLATES.map((t) => t.id)).size, ANNOUNCEMENT_TEMPLATES.length);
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
