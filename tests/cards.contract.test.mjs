// sf-cards (owner decision 2026-12-15, q-c34272f9e5): the pure half -- the
// record reading of js/cards.js and the sf.data adapter of data.mjs -- run in
// Node. The adapter is connected by the real connect-data (connect.mjs) to a
// real binding over an in-page source, on a stand-in element that records
// the cards' properties path. The browser half (the drawn cards, the whole
// card's link, the states, Show more with real clicks, the no-script page)
// is tests/browser/cards.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const {createDataClient, functionTransport} = await import('../src/core/js/data/client.mjs');
const {connectData} = await import('../src/core/js/data/connect.mjs');
const {followData} = await import('../src/core/js/data/follow.mjs');
const cards = await import('../src/smart/cards/js/cards.js');
const {cardsData, cardRecordOf, dateFieldOf} = await import('../src/smart/cards/data.mjs');
const manifest = JSON.parse(readFileSync(new URL('../src/smart/cards/component.json', import.meta.url), 'utf8'));

const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms));
const copy = (value) => JSON.parse(JSON.stringify(value));
async function until(check, what, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await tick(5);
  }
  assert.fail(`timed out: ${what}`);
}

// ------------------------------------------------------------------ the owner's three choices, as declared

test('the owner choices are the declared defaults: ratio 16/9, one link per card, the badge beside the date', () => {
  assert.equal(manifest.settings.ratio.default, '16/9');
  assert.equal(cards.DEFAULT_RATIO, '16/9');
  assert.deepEqual(manifest.settings.ratio.values, cards.RATIOS, 'the C188 (6) ratios');
  const template = readFileSync(new URL('../src/smart/cards/js/templates/default.js', import.meta.url), 'utf8');
  // The badge is drawn inside the meta row with the date, never above the title.
  const meta = template.indexOf('sf-cards-meta');
  assert.ok(meta > 0 && template.indexOf('sf-cards-badge') > meta, 'the badge is in the meta row');
  assert.ok(template.indexOf('sf-cards-date') > meta && template.indexOf('sf-cards-badge') > template.indexOf('sf-cards-date'), 'after the date');
  const sheet = readFileSync(new URL('../src/smart/cards/scss/_smart__cards.scss', import.meta.url), 'utf8');
  assert.match(sheet, /\.sf-cards-link::after\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;/u, 'the title link is stretched over the card');
  assert.match(sheet, /\.sf-cards-card > \.sf-cards-actions\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*2;/u, 'the card controls stand above it');
});

// ------------------------------------------------------------------ reading records

test('cardOf reads the cards shape leniently: a record without a title is not drawn; addresses are checked', () => {
  assert.equal(cards.cardOf({id: 1}), null);
  assert.equal(cards.cardOf({id: 1, title: '   '}), null);
  const card = cards.cardOf({id: 7, title: ' A ', text: 'T', url: '/a', image: '/a.jpg', date: '2026-12-12', badge: 'New'});
  assert.equal(card.id, '7');
  assert.equal(card.title, 'A');
  assert.equal(card.url, '/a');
  assert.equal(card.image.src, '/a.jpg');
  assert.equal(card.image.alt, '', 'decorative unless given');
  assert.deepEqual(card.badge, {text: 'New', scheme: cards.DEFAULT_BADGE_SCHEME, status: ''});
  assert.deepEqual(card.actions, []);
  for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:x', '//evil.example/x', 'data:text/html,x', 'vbscript:x']) {
    assert.equal(cards.cardOf({id: 1, title: 'x', url: bad}).url, '', bad);
  }
  for (const good of ['/news/1', 'news/1', '#a', '?p=2', 'https://example.com/a', 'http://example.com', 'mailto:a@b.c', 'tel:+700']) {
    assert.equal(cards.cardOf({id: 1, title: 'x', url: good}).url, good, good);
  }
  assert.equal(cards.cardOf({id: 1, title: 'x', image: 'data:image/svg+xml,%3Csvg%3E'}).image.src, 'data:image/svg+xml,%3Csvg%3E', 'an inline picture');
  assert.equal(cards.cardOf({id: 1, title: 'x', image: 'javascript:x'}).image, null);
});

test('badges take a scheme or a status word; anything else is the default scheme', () => {
  assert.deepEqual(cards.cardOf({id: 1, title: 'x', badge: {text: 'A', scheme: 'tertiary'}}).badge, {text: 'A', scheme: 'tertiary', status: ''});
  assert.deepEqual(cards.cardOf({id: 1, title: 'x', badge: {text: 'A', status: 'warning'}}).badge, {text: 'A', scheme: cards.DEFAULT_BADGE_SCHEME, status: 'warning'});
  assert.deepEqual(cards.cardOf({id: 1, title: 'x', badge: {text: 'A', scheme: 'pink'}}).badge, {text: 'A', scheme: cards.DEFAULT_BADGE_SCHEME, status: ''});
  assert.equal(cards.cardOf({id: 1, title: 'x', badge: {scheme: 'primary'}}).badge, null);
});

test('actions: at most three with id and text; a url makes a link', () => {
  const card = cards.cardOf({id: 1, title: 'x', actions: [
    {id: 'a', text: 'A'}, {text: 'no id'}, {id: 'b', text: 'B', url: '/b'}, {id: 'c', text: 'C', url: 'javascript:x'}, {id: 'd', text: 'D'},
  ]});
  assert.deepEqual(card.actions.map((action) => [action.id, action.url]), [['a', ''], ['b', '/b'], ['c', '']]);
});

test('cardsOf takes a JSON string, an array or {items}; a repeated id keeps its first card', () => {
  const list = [{id: 'a', title: 'A'}, {id: 'b', title: 'B'}, {id: 'a', title: 'A again'}, {title: 'no id'}];
  assert.deepEqual(cards.cardsOf(list).map((card) => [card.id, card.title]), [['a', 'A'], ['b', 'B'], ['card-4', 'no id']]);
  assert.deepEqual(cards.cardsOf(JSON.stringify(list)).map((card) => card.id), ['a', 'b', 'card-4']);
  assert.deepEqual(cards.cardsOf({items: list}).map((card) => card.id), ['a', 'b', 'card-4']);
  assert.deepEqual(cards.cardsOf('not json'), []);
  assert.deepEqual(cards.cardsOf(null), []);
  const shown = cards.cardsOf(list.slice(0, 2));
  assert.deepEqual(cards.appendCards(shown, [{id: 'b', title: 'B2'}, {id: 'c', title: 'C'}]).map((card) => [card.id, card.title]), [['a', 'A'], ['b', 'B'], ['c', 'C']]);
});

test('recordOf gives a card back as a record that reads to the same card', () => {
  const record = {id: 'n', title: 'T', text: 'x', url: '/n', image: {src: '/n.jpg', alt: 'N', width: 800, height: 450}, date: '2026-12-12', badge: {text: 'B', status: 'error'}, actions: [{id: 'a', text: 'A', url: '', icon: ''}]};
  const card = cards.cardOf(record);
  assert.deepEqual(cards.cardOf(cards.recordOf(card)), card);
});

test('ratios: the C188 (6) set, 16:9 and 16x9 spellings, auto has no class; the picture box keeps the ratio', () => {
  assert.equal(cards.ratioOf('16:9'), '16/9');
  assert.equal(cards.ratioOf('4x3'), '4/3');
  assert.equal(cards.ratioOf('5/4'), '16/9');
  assert.equal(cards.ratioOf(null), '16/9');
  assert.equal(cards.ratioClass('16/9'), 'sf-figure--ratio-16x9');
  assert.equal(cards.ratioClass('1/1'), 'sf-figure--ratio-1x1');
  assert.equal(cards.ratioClass('auto'), '');
  for (const ratio of cards.RATIOS.filter((one) => one !== 'auto')) {
    const [w, h] = ratio.split('/').map(Number);
    const box = cards.pictureBox({src: '/a.jpg'}, ratio);
    assert.ok(Math.abs(box.width / box.height - w / h) < 0.01, ratio);
  }
  assert.deepEqual(cards.pictureBox({src: '/a.jpg', width: 640, height: 480}, '16/9'), {width: 640, height: 480}, 'its own size wins');
});

test('dates: an ISO day is a day, a moment a moment; other text is shown as given', () => {
  assert.deepEqual(cards.dateOf('2026-12-12'), {datetime: '2026-12-12', day: true});
  assert.equal(cards.dateOf('2026-12-12T10:30:00Z').day, false);
  assert.deepEqual(cards.dateOf('вчера'), {text: 'вчера'});
  assert.equal(cards.dateOf(''), null);
  assert.equal(cards.dateOf('2026-13-40').text, '2026-13-40', 'not a real date');
});

// ------------------------------------------------------------------ the sf.data adapter

class Stand extends EventTarget {
  constructor(attributes = {}) {
    super();
    this.localName = 'sf-cards';
    this.attributes = new Map(Object.entries(attributes));
    this.calls = [];
    this.items = [];
    this.loading = false;
    this.failure = null;
    this.scope = new AbortController();
  }
  get sfScope() { return this.scope.signal; }
  get cards() { return cards.cardsOf(this.items); }
  hasAttribute(name) { return this.attributes.has(name); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  sfEventName(verb) { return `sf-cards-${verb}`; }
  emit(verb, detail) { return this.dispatchEvent(new CustomEvent(this.sfEventName(verb), {detail, cancelable: true})); }
  setItems(items) { this.calls.push(['setItems', items.map((item) => item.id)]); this.items = items; this.loading = false; this.failure = null; }
  loadFailed(failure) { this.calls.push(['loadFailed', failure.kind]); this.failure = failure; this.loading = false; }
  count(name) { return this.calls.filter((call) => call[0] === name).length; }
}

function newsServer({rows = 9, fields = null, refuse = null} = {}) {
  const data = Array.from({length: rows}, (_, i) => ({id: String(i + 1), revision: 'r1', title: `News ${i + 1}`, summary: `Text ${i + 1}`,
    link: `/news/${i + 1}`, picture: {id: `f${i + 1}`, name: `${i + 1}.jpg`, size: 1, mime: 'image/jpeg', url: `/img/${i + 1}.jpg`},
    published: `2026-12-${String(20 - i).padStart(2, '0')}`, tag: i % 2 ? '' : 'New'}));
  const schema = {revision: 's1', fields: fields ?? {
    title: {type: 'string'}, summary: {type: 'text'}, link: {type: 'url'},
    picture: {type: 'file'}, published: {type: 'date'}, tag: {type: 'string'},
  }};
  const server = {
    data, calls: [], how: refuse,
    async handle(message) {
      server.calls.push(copy(message));
      const base = {format: 'sf.data/1.0', sequence: message.sequence};
      if (message.op === 'describe') return {format: 'sf.data/1.0', answer: 'applied', formats: ['1.0'], extensions: [], sources: {news: {label: 'News', schema, paging: ['cursor'], max_page_size: 50, extensions: []}}};
      if (server.how === 'unavailable') return {...base, answer: 'unavailable', reason: 'temporarily-unavailable', retry_after: 1};
      if (server.how === 'forbidden') return {...base, answer: 'refused', reason: 'forbidden'};
      const q = message.query ?? {};
      const size = q.page?.size ?? 3;
      const start = q.page?.after !== undefined ? Number(q.page.after) : 0;
      const end = start + size;
      const page = {size, has_more: end < data.length};
      if (page.has_more) page.next = String(end);
      const answer = {...base, answer: 'applied', records: copy(data.slice(start, end)), page, echo: {page: {size}}};
      if (message.known_schema !== schema.revision) answer.schema = schema;
      return answer;
    },
  };
  return server;
}
const clientOver = (server) => createDataClient({transport: functionTransport((message) => server.handle(message)), coalesce: 0, root: {}});

async function connect(stand, client) {
  stand.onDataConnected = (binding, context) => followData(stand, binding, context, cardsData);
  const outcome = connectData(stand, {client});
  assert.equal(outcome.outcome, 'applied');
  return outcome.binding;
}

test('sf.data: roles become the card; the first date field is the date; more appends; loading before the first page', async () => {
  const server = newsServer();
  const stand = new Stand({'data-sf-source': 'news', 'data-sf-fields': 'badge:tag'});
  const binding = await connect(stand, clientOver(server));
  assert.equal(stand.loading, true, 'loading while the first page is on its way');
  await until(() => stand.count('setItems') === 1, 'first page');
  assert.deepEqual(stand.items.map((item) => item.id), ['1', '2', '3']);
  const [first, second] = stand.cards;
  assert.equal(first.title, 'News 1');
  assert.equal(first.text, 'Text 1', 'the first text field without a description role');
  assert.equal(first.url, '/news/1');
  assert.equal(first.image.src, '/img/1.jpg');
  assert.equal(first.date, '2026-12-20');
  assert.deepEqual(first.badge, {text: 'New', scheme: cards.DEFAULT_BADGE_SCHEME, status: ''});
  assert.equal(second.badge, null, 'an empty badge is no badge');
  await binding.more();
  await until(() => stand.count('setItems') === 2, 'second page');
  assert.deepEqual(stand.items.map((item) => item.id), ['1', '2', '3', '4', '5', '6'], 'the next page appended');
});

test('sf.data: a failed first read is the failure (error / no-access), never the empty list; retry reads the same query', async () => {
  const server = newsServer({refuse: 'unavailable'});
  const stand = new Stand({'data-sf-source': 'news'});
  const binding = await connect(stand, clientOver(server));
  await until(() => stand.failure?.kind === 'error', 'failure');
  assert.equal(stand.count('setItems'), 0);
  server.how = null;
  stand.emit('retry', {});
  await until(() => binding.status === 'ready' && stand.count('setItems') === 1, 'retry draws');
  const reads = server.calls.filter((call) => call.op === 'read');
  assert.deepEqual(reads[1].query, reads[0].query);
  const denied = new Stand({'data-sf-source': 'news'});
  await connect(denied, clientOver(newsServer({refuse: 'forbidden'})));
  await until(() => denied.failure?.kind === 'no-access', 'no access');
});

test('sf.data: an empty ready answer is the empty list; the helpers read roles and dates', async () => {
  const stand = new Stand({'data-sf-source': 'news'});
  await connect(stand, clientOver(newsServer({rows: 0})));
  await until(() => stand.count('setItems') === 1, 'empty');
  assert.deepEqual(stand.items, []);
  assert.equal(stand.failure, null);
  assert.equal(dateFieldOf({fields: {a: {type: 'string'}, b: {type: 'datetime'}, c: {type: 'date'}}}), 'b');
  assert.equal(dateFieldOf({fields: {a: {type: 'date', deprecated: true}}}), null);
  assert.deepEqual(cardRecordOf({id: '1', label: 'A', href: '/a', src: '/a.jpg', description: 'd', badge: 'B', caption: '2026-01-02'}),
    {id: '1', title: 'A', url: '/a', image: {src: '/a.jpg', alt: ''}, text: 'd', badge: 'B', date: '2026-01-02'});
  assert.deepEqual(cardRecordOf({id: '1', label: 'A'}, {id: '1', when: '2026-01-03', body: 'b'}, 'when', 'body'), {id: '1', title: 'A', text: 'b', date: '2026-01-03'});
});
