// The count of a text field with a limit shows from 80 % of the limit (owner
// decision C141 (1): «from 80 %»), not only above it: a 100-character limit
// shows the count at the 80th character (GB4 acceptance follow-up (1)).
import test from 'node:test';
import assert from 'node:assert/strict';
import {charCount, countAnnouncement, COUNT_FROM} from '../src/smart/helpers/char-count.js';

test('the count shows at exactly 80 % of the limit', () => {
  assert.equal(COUNT_FROM, 0.8);
  const at = charCount(80, 100);
  assert.equal(at.near, true);
  assert.equal(at.shown, true);
  assert.equal(at.level, 'near');
});

test('below 80 % nothing shows; past the limit it is over', () => {
  assert.equal(charCount(79, 100).shown, false);
  assert.equal(charCount(79, 100).level, '');
  assert.equal(charCount(100, 100).level, 'near');
  assert.equal(charCount(101, 100).level, 'over');
});

test('a limit whose 80 % is not whole shows from the next character', () => {
  // 80 % of 7 is 5.6: the 6th character is the first at or past it.
  assert.equal(charCount(5, 7).shown, false);
  assert.equal(charCount(6, 7).shown, true);
});

test('counter shows the count always; no limit counts nothing', () => {
  assert.equal(charCount(1, 100, {always: true}).shown, true);
  assert.equal(charCount(1, 100, {always: true}).level, '');
  assert.equal(charCount(500, 0).shown, false);
});

// A Smart word says nothing while the page language's words are on their way
// (core/js/page-language.js); the polite line kept that nothing until the
// count crossed a threshold (ui-control evidence
// 2026-12-14-sf-data-loading-words-accept, B2: sf-input-textarea's «131 / 160»
// was never said).
test('countAnnouncement: a level kept with nothing said is said at the next call; a said line is kept', () => {
  const near = charCount(131, 160);
  let words = '';
  const say = () => words;
  const first = countAnnouncement(near, '', '', say);
  assert.deepEqual(first, {level: 'near', said: ''});
  words = '131 / 160';
  const second = countAnnouncement(charCount(132, 160), first.level, first.said, say);
  assert.deepEqual(second, {level: 'near', said: '131 / 160'});
  words = '133 / 160';
  assert.deepEqual(countAnnouncement(charCount(133, 160), second.level, second.said, say), {level: 'near', said: '131 / 160'},
    'within a level the line is not said again');
  assert.deepEqual(countAnnouncement(charCount(10, 160), 'near', '131 / 160', say), {level: '', said: ''});
});
