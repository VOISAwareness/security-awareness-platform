import test from "node:test";
import assert from "node:assert/strict";

import {
  NO_TRAINING,
  choiceFromDraft,
  cleanExpireDays,
  expiryText,
  isoToUsDate,
  rolloutSteps,
  stepNumber,
  trainingFields,
  trainingStepProblem,
  usToIsoDate,
} from "./announcementTraining.js";

test("the training step is step 3 only when an On-Click attaches a path", () => {
  assert.deepEqual(rolloutSteps(false).map((s) => s.id), ["details", "email", "review"]);
  assert.deepEqual(rolloutSteps(true).map((s) => [s.id, s.step]), [["details", 1], ["email", 2], ["training", 3], ["review", 4]]);
  assert.equal(stepNumber("review", true), 4);
  assert.equal(stepNumber("review", false), 3);
  assert.equal(stepNumber("training", false), 0);
});

test("dates go between the date input and mm/dd/yyyy", () => {
  assert.equal(isoToUsDate("2026-12-31"), "12/31/2026");
  assert.equal(isoToUsDate("31/12/2026"), "");
  assert.equal(usToIsoDate("1/5/2027"), "2027-01-05");
  assert.equal(usToIsoDate("junk"), "");
  assert.equal(cleanExpireDays("3"), 3);
  assert.equal(cleanExpireDays("0"), null);
  assert.equal(cleanExpireDays("2.5"), null);
  assert.equal(cleanExpireDays("366"), null);
});

test("the step needs a path, Mandatory or not, and one expiry", () => {
  const today = "2026-12-02";
  const ok = { pathId: "TP-00001", mandatory: "Yes", expireType: "DAYS", expireDays: "4" };
  assert.equal(trainingStepProblem(ok, today), "");
  assert.match(trainingStepProblem({ ...ok, pathId: "" }, today), /Training Path/);
  assert.match(trainingStepProblem({ ...ok, mandatory: "" }, today), /Mandatory/);
  assert.match(trainingStepProblem({ ...ok, expireType: "" }, today), /expires/);
  assert.match(trainingStepProblem({ ...ok, expireDays: "0" }, today), /days/);
  const byDate = { ...ok, expireType: "DATE", expireDate: "2026-12-31" };
  assert.equal(trainingStepProblem(byDate, today), "");
  assert.match(trainingStepProblem({ ...byDate, expireDate: "2026-11-30" }, today), /past/);
  assert.match(trainingStepProblem({ ...byDate, expireDate: "" }, today), /Expiration Date/);
});

test("the columns the roll-out keeps, and back again", () => {
  const byDate = trainingFields({ pathId: "TP-00002", pathName: "Phish 101", mandatory: "Yes", expireType: "DATE", expireDate: "2026-12-31", expireDays: "9" });
  assert.deepEqual(byDate, {
    training: "Yes", mandatory: "Yes", trainingPathAttached: "TP-00002", trainingPathName: "Phish 101",
    trainingExpireType: "DATE", trainingExpireDate: "12/31/2026",
  });
  assert.deepEqual(choiceFromDraft(byDate), {
    pathId: "TP-00002", pathName: "Phish 101", mandatory: "Yes", expireType: "DATE", expireDate: "2026-12-31", expireDays: "",
  });
  const byDays = trainingFields({ pathId: "TP-1", mandatory: "No", expireType: "DAYS", expireDays: "3" });
  assert.equal(byDays.mandatory, "No");
  assert.equal(byDays.trainingExpireDate, 3);
  assert.equal(expiryText(byDays), "3 days after acknowledging");
  assert.equal(expiryText(byDate), "12/31/2026");
  assert.equal(expiryText(NO_TRAINING), "");
  assert.deepEqual(NO_TRAINING, {
    training: "No", mandatory: "NA", trainingPathAttached: "", trainingPathName: "", trainingExpireType: "", trainingExpireDate: "",
  });
  assert.equal(choiceFromDraft(NO_TRAINING).pathId, "");
});
