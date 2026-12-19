// sf-cards' pure part: the records it is given, made safe and in one shape,
// and the few decisions the template reads (owner decision 2026-12-15,
// q-c34272f9e5; study ui-control control/research/2026-12-13-site-cards).
// No DOM: Node tests run it.
//
// A record is the `cards` shape of composition-blocks.v1 (data.shapes.cards):
//   {id, title, text, url, image: {src, alt}, date, badge}
// read leniently, because a page writes it by hand: image may be a plain
// address, badge may be {text, scheme}, and image may carry width and height.
// A record without a title is not a card and is left out.

// The image ratios of one list (owner decision C188 (6)); the figure's own
// classes draw them (component.figure). auto: no ratio class, each picture
// its own shape.
export const RATIOS = Object.freeze(['1/1', '4/3', '3/2', '16/9', '21/9', 'auto']);
export const DEFAULT_RATIO = '16/9';

// The badge colours a record may name: sf-badge's schemes, or a status word
// of the shared vocabulary (sf-badge's status axis). Anything else is the
// default scheme, as on the study's page.
export const BADGE_SCHEMES = Object.freeze(['neutral', 'primary', 'secondary', 'tertiary', 'on-surface']);
export const BADGE_STATUSES = Object.freeze(['info', 'success', 'warning', 'error']);
export const DEFAULT_BADGE_SCHEME = 'secondary';

// The most actions a card carries (C188 (1): one row, the main one first).
export const MAX_ACTIONS = 3;

// How many cards the loading state draws: one row of the grid at a desktop
// and a short list on a phone. A page that knows its page size prints its
// own skeleton (the first-paint skeleton of its example).
export const LOADING_CARDS = 3;

// The picture's reserved box before it loads, by ratio: width and height
// attributes whose proportion is the frame's, so a browser without the
// ratio class (no sheet yet) still keeps the box.
const BOX = Object.freeze({'1/1': [400, 400], '4/3': [400, 300], '3/2': [420, 280], '16/9': [400, 225], '21/9': [420, 180]});

const text = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
};

/**
 * An address a card may link to or show: http(s), mailto, tel, or a relative
 * reference without a scheme that does not start with // . Anything else --
 * javascript:, data:, a protocol-relative address -- is no address ('').
 */
export function safeAddress(value) {
  const address = text(value);
  if (!address || [...address].some((char) => char.charCodeAt(0) <= 0x20 || char === '\\')) return '';
  if (address.startsWith('//')) return '';
  const scheme = /^([a-z][a-z0-9+.-]*):/iu.exec(address);
  if (!scheme) return address;
  return ['http', 'https', 'mailto', 'tel'].includes(scheme[1].toLowerCase()) ? address : '';
}

/** The ratio setting as one of RATIOS (16/9 for anything else); 16:9 and 16x9 are read too. */
export function ratioOf(value) {
  const given = text(value).replace(/[:x]/u, '/');
  return RATIOS.includes(given) ? given : DEFAULT_RATIO;
}

/** The figure's ratio class (sf-figure--ratio-16x9), '' for auto. */
export function ratioClass(ratio) {
  const shown = ratioOf(ratio);
  return shown === 'auto' ? '' : `sf-figure--ratio-${shown.replace('/', 'x')}`;
}

/** The width and height attributes of a picture in that ratio; its own when it gives them. */
export function pictureBox(image, ratio) {
  const width = Number(image?.width);
  const height = Number(image?.height);
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) return {width: Math.round(width), height: Math.round(height)};
  const box = BOX[ratioOf(ratio)];
  return box ? {width: box[0], height: box[1]} : null;
}

/**
 * A picture's address: what safeAddress allows, and a data:image/ address
 * (an <img> runs no script, so an inline SVG or PNG is safe to show).
 */
export function safeImage(value) {
  const address = text(value);
  if (/^data:image\//iu.test(address) && ![...address].some((char) => char.charCodeAt(0) < 0x20)) return address;
  return safeAddress(address);
}

function imageOf(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const src = safeImage(value);
    return src ? {src, alt: ''} : null;
  }
  if (typeof value !== 'object') return null;
  const src = safeImage(value.src ?? value.url);
  if (!src) return null;
  const image = {src, alt: text(value.alt)};
  if (Number(value.width) > 0 && Number(value.height) > 0) {
    image.width = Number(value.width);
    image.height = Number(value.height);
  }
  return image;
}

function badgeOf(value) {
  if (!value) return null;
  const said = typeof value === 'object' ? text(value.text ?? value.label) : text(value);
  if (!said) return null;
  const colour = typeof value === 'object' ? text(value.scheme ?? value.status) : '';
  if (BADGE_STATUSES.includes(colour)) return {text: said, scheme: DEFAULT_BADGE_SCHEME, status: colour};
  return {text: said, scheme: BADGE_SCHEMES.includes(colour) ? colour : DEFAULT_BADGE_SCHEME, status: ''};
}

// A card's own controls (C188 (1), the .sf-actions row at its foot): each
// {id, text, url?, icon?}; with url a link, without it a button that sends
// the cards' action event. They stand above the card's stretched link.
function actionsOf(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const action of value) {
    if (!action || typeof action !== 'object') continue;
    const id = text(action.id);
    const said = text(action.text ?? action.label);
    if (!id || !said) continue;
    out.push({id, text: said, url: safeAddress(action.url ?? action.href), icon: text(action.icon)});
    if (out.length === MAX_ACTIONS) break;
  }
  return out;
}

/**
 * One record as a card: {id, title, text, url, image, date, badge, actions}, every
 * part safe and present ('' or null when the record has none); null when
 * the record has no title.
 */
export function cardOf(record, index = 0) {
  if (!record || typeof record !== 'object') return null;
  const title = text(record.title);
  if (!title) return null;
  const id = text(record.id) || `card-${index + 1}`;
  return {
    id,
    title,
    text: text(record.text),
    url: safeAddress(record.url),
    image: imageOf(record.image),
    date: text(record.date),
    badge: badgeOf(record.badge),
    actions: actionsOf(record.actions),
  };
}

/** The records as cards, in order; a JSON string is read; an id repeated keeps its first card. */
export function cardsOf(value) {
  let list = value;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  if (list && !Array.isArray(list) && typeof list === 'object' && Array.isArray(list.items)) list = list.items;
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  list.forEach((record, index) => {
    const card = cardOf(record, index);
    if (!card || seen.has(card.id)) return;
    seen.add(card.id);
    out.push(card);
  });
  return out;
}

/** Records added after the shown ones: those whose id is new, in order. */
export function appendCards(shown, more) {
  const known = new Set(shown.map((card) => card.id));
  return [...shown, ...cardsOf(more).filter((card) => !known.has(card.id))];
}

// A calendar day alone (2026-12-12): written on its own day in every time
// zone. A moment with a time is the reader's clock.
const DAY = /^\d{4}-\d{2}-\d{2}$/u;

/**
 * What the card's date line shows: {datetime, day} for a date the platform
 * reads (datetime for the <time> element; day true for a calendar day,
 * which is written in UTC so it never moves a day), or {text} for a date
 * it cannot read, shown as given.
 */
export function dateOf(value) {
  const given = text(value);
  if (!given) return null;
  const moment = new Date(given);
  if (Number.isNaN(moment.getTime())) return {text: given};
  return {datetime: given, day: DAY.test(given)};
}

/** A card as a record of the cards shape again (what appendItems keeps). */
export function recordOf(card) {
  const record = {id: card.id, title: card.title};
  if (card.text) record.text = card.text;
  if (card.url) record.url = card.url;
  if (card.image) record.image = {...card.image};
  if (card.date) record.date = card.date;
  if (card.badge) record.badge = card.badge.status ? {text: card.badge.text, status: card.badge.status} : {text: card.badge.text, scheme: card.badge.scheme};
  if (card.actions?.length) record.actions = card.actions.map((action) => ({...action}));
  return record;
}

/**
 * The records of cards a server printed in the element's own markup (its
 * first paint, data-sf-static): read back when the page gave the element no
 * records, so the drawn list is the printed one and more can be appended to
 * it. `root` is the printed node (or anything with querySelectorAll).
 */
export function printedRecords(root) {
  const items = typeof root?.querySelectorAll === 'function' ? [...root.querySelectorAll('li[data-sf-record]')] : [];
  return items.map((item) => {
    const one = (selector) => item.querySelector(selector);
    const link = one('.sf-cards-link');
    const title = one('.sf-cards-title');
    const record = {id: item.getAttribute('data-sf-record'), title: (title?.textContent ?? '').trim()};
    if (link?.getAttribute('href')) record.url = link.getAttribute('href');
    const said = one('.sf-cards-text');
    if (said) record.text = said.textContent.trim();
    const image = one('.sf-cards-figure img');
    if (image?.getAttribute('src')) {
      record.image = {src: image.getAttribute('src'), alt: image.getAttribute('alt') ?? ''};
    }
    const date = one('.sf-cards-date');
    if (date) record.date = date.getAttribute('datetime') || date.textContent.trim();
    const badge = one('.sf-cards-badge');
    if (badge?.getAttribute('text')) {
      record.badge = badge.getAttribute('status') ? {text: badge.getAttribute('text'), status: badge.getAttribute('status')}
        : {text: badge.getAttribute('text'), scheme: badge.getAttribute('scheme') || DEFAULT_BADGE_SCHEME};
    }
    const actions = [...item.querySelectorAll('.sf-cards-action')].map((action) => ({
      // The host's data-action is moved to the control it draws (smart base).
      id: action.getAttribute('data-action') ?? action.querySelector('[data-action]')?.getAttribute('data-action') ?? '',
      text: action.getAttribute('text') ?? '',
      url: action.getAttribute('href') ?? '',
      icon: action.getAttribute('icon') ?? '',
    }));
    if (actions.length) record.actions = actions;
    return record;
  }).filter((record) => record.id && record.title);
}
