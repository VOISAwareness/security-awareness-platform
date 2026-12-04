import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LANDING_ACTIONS,
  TRAINING_LINK,
  isLandingAction,
  landingAction,
  landingLink,
  parseLandingLink,
  previewLandingHtml,
  trainingLinksIn,
} from './landingActions.js';

test('a landing page has one On-Click: Redirect to My Training Page', () => {
  assert.deepEqual(LANDING_ACTIONS.map((a) => a.label), ['Redirect to My Training Page']);
  assert.equal(landingAction('my-training').points, false);
  assert.equal(isLandingAction('my-training'), true);
  for (const other of ['ack', 'landing', 'compromise', 'training', '']) assert.equal(isLandingAction(other), false);
});

test('the On-Click writes the placeholder the tracking Lambda fills in', () => {
  assert.equal(landingLink('my-training'), '{{trainingLink}}');
  assert.deepEqual(parseLandingLink(' {{ trainingLink }} '), { action: 'my-training' });
  for (const href of ['', '#', '/my-training', '{{phishLink}}', '{{ackLink}}']) assert.equal(parseLandingLink(href), null);
});

test('counts the My Training links on a page', () => {
  assert.equal(trainingLinksIn(`<a href="${TRAINING_LINK}">a</a><a href='{{trainingLink}}'>b</a><a href="#">c</a>`), 2);
  assert.equal(trainingLinksIn(''), 0);
});

test('a preview sends the My Training links to the app', () => {
  assert.equal(previewLandingHtml('<a href="{{trainingLink}}">Go</a>', 'https://app.example/'), '<a href="https://app.example/my-training">Go</a>');
});
