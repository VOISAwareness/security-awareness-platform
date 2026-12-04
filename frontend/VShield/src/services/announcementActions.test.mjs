import test from "node:test";
import assert from "node:assert/strict";

import {
  ACK_LINK,
  ANNOUNCEMENT_ACTIONS,
  ackLink,
  ackLinksIn,
  ackPointsIn,
  announcementProblem,
  cleanAckPoints,
  isAnnouncementAction,
  legacyPathIn,
  parseAckLink,
  previewAckHtml,
  rolloutAckPoints,
  wantsTrainingPath,
} from "./announcementActions.js";

test("there are the four On-Click options, each registering the acknowledgement", () => {
  assert.deepEqual(ANNOUNCEMENT_ACTIONS.map((a) => a.id), ["ack", "ack-path", "ack-myspace", "ack-courses"]);
  assert.ok(ANNOUNCEMENT_ACTIONS.every((a) => a.label.includes("Register Acknowledgement")));
  assert.ok(isAnnouncementAction("ack-path") && !isAnnouncementAction("landing"));
  assert.ok(!isAnnouncementAction("ack-package"));
  // points are set for the two that only acknowledge or attach a path
  assert.deepEqual(ANNOUNCEMENT_ACTIONS.filter((a) => a.points).map((a) => a.id), ["ack", "ack-path"]);
});

test("each action writes the link the sender and tracking read (no path on it)", () => {
  assert.equal(ackLink("ack"), ACK_LINK);
  assert.equal(ackLink("ack-myspace"), "{{ackLink}}?then=myspace");
  assert.equal(ackLink("ack-path"), "{{ackLink}}?then=path");
  assert.equal(ackLink("ack-courses"), "{{ackLink}}?then=courses");
  assert.equal(ackLink("nonsense"), ACK_LINK);
});

test("a link reads back as its action; older links keep their path", () => {
  assert.deepEqual(parseAckLink("{{ackLink}}"), { action: "ack", pathId: "" });
  assert.deepEqual(parseAckLink("{{ackLink}}?then=path"), { action: "ack-path", pathId: "" });
  assert.deepEqual(parseAckLink("{{ ackLink }}?then=path&amp;path=TP-7"), { action: "ack-path", pathId: "TP-7" });
  // the retired "Launch Training Package" now attaches its path
  assert.deepEqual(parseAckLink("{{ackLink}}?then=package&path=TP%209"), { action: "ack-path", pathId: "TP 9" });
  assert.deepEqual(parseAckLink("{{ackLink}}?then=myspace&path=TP-1"), { action: "ack-myspace", pathId: "" });
  assert.deepEqual(parseAckLink("{{ackLink}}?then=courses"), { action: "ack-courses", pathId: "" });
  assert.equal(parseAckLink("{{phishLink}}"), null);
  assert.equal(parseAckLink("https://x.example/?{{ackLink}}"), null);
  assert.equal(parseAckLink(""), null);
});

test("an announcement needs an acknowledgement On-Click", () => {
  assert.match(announcementProblem("<p>Hello</p>"), /On-Click/);
  assert.match(announcementProblem('<a href="{{phishLink}}">x</a>'), /On-Click/);
  assert.equal(announcementProblem('<a href="{{ackLink}}">I acknowledge</a>'), "");
  assert.equal(announcementProblem('<a href="{{ackLink}}?then=path">x</a>'), "");
  assert.equal(ackLinksIn('<a href="{{ackLink}}">a</a><a href="#">b</a><a href="{{ackLink}}?then=myspace">c</a>').length, 2);
});

test("the training step is wanted only for Attach Training Path", () => {
  assert.equal(wantsTrainingPath('<a href="{{ackLink}}">a</a>'), false);
  assert.equal(wantsTrainingPath('<a href="{{ackLink}}?then=myspace">a</a>'), false);
  assert.equal(wantsTrainingPath('<a href="{{ackLink}}?then=courses">a</a>'), false);
  assert.equal(wantsTrainingPath('<a href="{{ackLink}}?then=path">a</a>'), true);
  assert.equal(wantsTrainingPath("<a href='{{ackLink}}?then=package&amp;path=TP-2'>a</a>"), true);
  assert.equal(legacyPathIn('<a href="{{ackLink}}?then=path">a</a>'), "");
  assert.equal(legacyPathIn('<a href="{{ackLink}}?then=path&amp;path=TP-3">a</a>'), "TP-3");
});

test("acknowledgement points come from the On-Click elements", () => {
  assert.equal(ackPointsIn('<a href="{{ackLink}}">a</a>'), null);
  assert.equal(ackPointsIn('<div data-ack-points="15"><a href="{{ackLink}}">a</a></div>'), 15);
  assert.equal(ackPointsIn('<div data-ack-points="5"></div><a data-ack-points=\'20\'>b</a>'), 20);
  assert.equal(ackPointsIn('<div data-ack-points="-5"></div>'), 0);
  assert.equal(rolloutAckPoints('<a href="{{ackLink}}">a</a>', 50), 50);
  assert.equal(rolloutAckPoints('<a data-ack-points="0" href="{{ackLink}}">a</a>', 50), 0);
  assert.equal(rolloutAckPoints("", undefined), 0);
  assert.equal(cleanAckPoints("12.7"), 12);
  assert.equal(cleanAckPoints("x"), 0);
  assert.equal(cleanAckPoints(5000), 1000);
});

test("the preview's acknowledgement links go nowhere", () => {
  assert.equal(
    previewAckHtml('<a href="{{ackLink}}?then=path&amp;path=TP-7">Go</a><a href="https://x.example">x</a>'),
    '<a href="#">Go</a><a href="https://x.example">x</a>',
  );
});

test("an acknowledgement is worth +30 until the author changes it", async () => {
  const { DEFAULT_ACK_POINTS, cleanAckPoints } = await import("./announcementActions.js");
  assert.equal(DEFAULT_ACK_POINTS, 30);
  assert.equal(cleanAckPoints(DEFAULT_ACK_POINTS), 30);
});
