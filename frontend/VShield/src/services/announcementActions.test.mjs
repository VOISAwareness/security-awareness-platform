import test from "node:test";
import assert from "node:assert/strict";

import {
  ACK_LINK,
  ANNOUNCEMENT_ACTIONS,
  ackLink,
  ackLinksIn,
  announcementProblem,
  isAnnouncementAction,
  parseAckLink,
  previewAckHtml,
} from "./announcementActions.js";

test("there are the four On-Click options, each registering the acknowledgement", () => {
  assert.deepEqual(ANNOUNCEMENT_ACTIONS.map((a) => a.id), ["ack", "ack-package", "ack-path", "ack-myspace"]);
  assert.ok(ANNOUNCEMENT_ACTIONS.every((a) => a.label.includes("Register Acknowledgement")));
  assert.ok(isAnnouncementAction("ack-path") && !isAnnouncementAction("landing"));
});

test("each action writes the link the sender and tracking read", () => {
  assert.equal(ackLink("ack"), ACK_LINK);
  assert.equal(ackLink("ack-myspace"), "{{ackLink}}?then=myspace");
  assert.equal(ackLink("ack-path", "TP-7"), "{{ackLink}}?then=path&path=TP-7");
  assert.equal(ackLink("ack-package", "TP 9/x"), "{{ackLink}}?then=package&path=TP%209%2Fx");
  assert.equal(ackLink("nonsense"), ACK_LINK);
});

test("a link reads back as its action and path", () => {
  assert.deepEqual(parseAckLink("{{ackLink}}"), { action: "ack", pathId: "" });
  assert.deepEqual(parseAckLink("{{ ackLink }}?then=path&amp;path=TP-7"), { action: "ack-path", pathId: "TP-7" });
  assert.deepEqual(parseAckLink(ackLink("ack-package", "TP 9/x")), { action: "ack-package", pathId: "TP 9/x" });
  assert.deepEqual(parseAckLink("{{ackLink}}?then=myspace&path=TP-1"), { action: "ack-myspace", pathId: "" });
  assert.equal(parseAckLink("{{phishLink}}"), null);
  assert.equal(parseAckLink("https://x.example/?{{ackLink}}"), null);
  assert.equal(parseAckLink(""), null);
});

test("an announcement needs an acknowledgement On-Click, with its path where it assigns one", () => {
  assert.match(announcementProblem("<p>Hello</p>"), /On-Click/);
  assert.match(announcementProblem('<a href="{{phishLink}}">x</a>'), /On-Click/);
  assert.equal(announcementProblem('<a href="{{ackLink}}">I acknowledge</a>'), "");
  assert.match(announcementProblem('<a href="{{ackLink}}?then=path&amp;path=">x</a>'), /Choose the training path/);
  assert.equal(announcementProblem(`<a href='${ackLink("ack-package", "TP-1")}'>x</a>`), "");
  assert.equal(ackLinksIn('<a href="{{ackLink}}">a</a><a href="#">b</a><a href="{{ackLink}}?then=myspace">c</a>').length, 2);
});

test("the preview's acknowledgement links go nowhere", () => {
  assert.equal(
    previewAckHtml('<a href="{{ackLink}}?then=path&amp;path=TP-7">Go</a><a href="https://x.example">x</a>'),
    '<a href="#">Go</a><a href="https://x.example">x</a>',
  );
});
