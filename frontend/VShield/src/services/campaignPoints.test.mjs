import assert from 'node:assert/strict';
import test from 'node:test';

import { campaignPoints, canEditPoints, pointsNow, pointsOpen, readPoints } from './campaignPoints.js';

const OWN = { Opened: 5, Clicked: -10, Compromised: -20, Reported: 100, Trained: 40, Evaluated: 40 };

test("a campaign's own points win over the engine's", () => {
  const shown = campaignPoints({ pointsRules: OWN, pointsVersion: 3 }, { Clicked: -999 });
  assert.deepEqual(shown, { points: OWN, own: true, version: 3 });
});

test('a campaign made before campaigns had their own points shows the engine\'s', () => {
  const shown = campaignPoints({ status: 'DRAFT' }, { Opened: 0, Clicked: -30 });
  assert.equal(shown.own, false);
  assert.equal(shown.version, 0);
  assert.equal(shown.points.Clicked, -30);
  assert.equal(shown.points.Reported, null);
});

test('the points stay open until the campaign is approved or rejected', () => {
  assert.equal(pointsOpen({ status: 'DRAFT' }), true);
  assert.equal(pointsOpen({}), true); // not saved yet
  assert.equal(pointsOpen({ status: 'PENDING_APPROVAL' }), true);
  assert.equal(pointsOpen({ status: 'REJECTED', changesRequested: true }), true);
  assert.equal(pointsOpen({ status: 'REJECTED' }), false);
  assert.equal(pointsOpen({ status: 'APPROVED' }), false);
  assert.equal(pointsOpen({ status: 'SENT' }), false);
});

test('the creator, an Admin or a Campaign Manager may change them', () => {
  const mine = { status: 'DRAFT', createdBy: 'Cara@x.example' };
  assert.equal(canEditPoints(mine, { role: 'Campaign Creator', actor: 'cara@x.example' }), true);
  assert.equal(canEditPoints(mine, { role: 'Campaign Creator', actor: 'otto@x.example' }), false);
  assert.equal(canEditPoints(mine, { role: 'Admin', actor: 'ada@x.example' }), true);
  assert.equal(canEditPoints(mine, { role: 'Campaign Manager', actor: 'otto@x.example' }), true);
  assert.equal(canEditPoints({ ...mine, status: 'APPROVED' }, { role: 'Admin', actor: 'ada@x.example' }), false);
});

test('every action needs a whole number within the limit', () => {
  assert.deepEqual(readPoints({ ...OWN, Clicked: '-10' }), { points: OWN, problem: null });
  assert.match(readPoints({ ...OWN, Clicked: '' }).problem, /Clicked/);
  assert.match(readPoints({ ...OWN, Clicked: '2.5' }).problem, /whole number/);
  assert.match(readPoints({ ...OWN, Reported: 5000 }).problem, /between/);
});

test('a refused change hands back the points as they are now', () => {
  const now = { pointsRules: OWN, pointsVersion: 4 };
  assert.deepEqual(pointsNow({ status: 409, payload: { data: now } }), now);
  assert.equal(pointsNow({ status: 500, payload: { data: now } }), null);
  assert.equal(pointsNow(new Error('offline')), null);
});
