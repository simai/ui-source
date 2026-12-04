// sf-list-timeline: a short history read from the top -- recent server
// actions, an audit, a record's history, a notifications page, a job's
// history:
//
//   <sf-list-timeline><script type="application/json" data-sf-settings>
//     {"items": [{"id": "e1", "time": "2026-11-09T14:30:00+03:00", "icon": "swap_horiz",
//       "actor": {"name": "Анна Котова", "hue": "teal"}, "title": "изменила статус",
//       "change": {"label": "Статус", "before": "Собран", "after": "Передан в доставку"}}]}
//   </script></sf-list-timeline>
//
// 1.1 (owner decision C40, R092 option 1) builds the event from the
// Framework's shared parts: the marker on the line is .sf-featured-icon (its
// tone the status; a dot when the event has no icon), the actor sf-avatar
// line and a bold name at the start of the sentence, a field change
// sf-change, the time sf-time in one quiet line «time · text», a comment the
// text in an outline, and the day headings block list's .sf-group-heading.
// Runs of one actor and kind longer than collapse keep their first collapse
// events and fold the rest into «Ещё N», revealed in place; state done|current|upcoming draws steps. The list keeps the
// host's order, and stores and loads nothing.
//
// 1.4 (owner decision C204, route study R226): a step list's line is the one
// sf-steps draws (C101): passed a 2 px primary line, ahead the quiet
// hairline; the kind of a segment (walk, bus) is the event's icon, never the
// line. An event may hold its own sub-events (items) under a quiet
// disclosure row (summary, else «Ещё N событий»): folded until pressed,
// drawn in place a rung smaller; the same folds the middle of a long log.
// An event's slot names host content placed under its meta line.
//
// From its component.json (standard simai.smart-component 1.3.15 §3, §4,
// §8): the settings are made by core/js/element-manifest.js, the words are
// the language files'.
import SfBaseElement from '../../core/js/smart-base';
import {elementFromManifest} from '../../core/js/element-manifest';
import {calendarDayOffset, knownTimeZone, msUntilNextDay, toDate} from '../../core/js/format-date.js';
import {formatRelativeDay} from '../../core/js/format-relative.js';
import {noteDeprecated} from '../../core/js/deprecations.js';
import {renderListTimelineTemplate} from './js/templates/default';
import {foldRuns} from './js/fold-runs.mjs';
import manifest from './component.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).
import './scss/index.scss';

// The day headings' ids, one set per list on the page (stable across renders).
let sequence = 0;

export const STATUSES = ['neutral', 'success', 'warning', 'error', 'info'];
export const KINDS = ['event', 'comment', 'sms'];
export const STATES = ['done', 'current', 'upcoming'];
// The glyph a kind puts on the marker when the event names none.
export const KIND_ICONS = {comment: 'chat_bubble', sms: 'phone_iphone'};
// The marker's tone: only error, warning and success colour it (C40); info
// is said in words and drawn neutral.
export const TONES = {error: 'error', warning: 'warning', success: 'success'};
const DENSITY_REMOVE_AFTER = '2027-01-01';

const text = (value) => (value === undefined || value === null ? '' : String(value).trim());
// How deep sub-events nest (C204 (2)): an event's items, theirs, and theirs.
export const MAX_DEPTH = 3;

/** An event's status: the five words; danger is read as error, anything else as neutral. */
export function statusOf(value) {
  const word = text(value).toLowerCase();
  if (word === 'danger') return 'error';
  return STATUSES.includes(word) ? word : 'neutral';
}

/** Who did it: {name, avatar, hue, system}, from a string (1.0) or an object (1.1); null when nobody. */
export function actorOf(value) {
  if (value && typeof value === 'object') {
    const name = text(value.name);
    if (!name) return null;
    return {name, avatar: text(value.avatar), hue: text(value.hue), system: value.system === true};
  }
  const name = text(value);
  return name ? {name, avatar: '', hue: '', system: false} : null;
}

/** A field change: [{label, before, after}] from one object or a list; [] when none. */
export function changesOf(value) {
  const list = Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : [];
  return list.filter((one) => one && typeof one === 'object')
    .map((one) => ({label: text(one.label), before: one.before ?? null, after: one.after ?? null}));
}

/**
 * The events as given, made safe, in the host's order: an event without an
 * id or a title, or with an id seen before, is left out; a time that is no
 * date is none. An event's sub-events (items) are made safe the same way,
 * their ids unique across the whole list, down to MAX_DEPTH levels.
 */
export function normalizeItems(value, seen = new Set(), depth = 0) {
  const list = Array.isArray(value) ? value : [];
  const items = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = text(item.id);
    const title = text(item.title);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const kind = KINDS.includes(text(item.kind)) ? text(item.kind) : 'event';
    const state = STATES.includes(text(item.state)) ? text(item.state) : '';
    items.push({
      id,
      title,
      kind,
      state,
      at: toDate(typeof item.time === 'number' ? item.time : text(item.time)),
      text: text(item.text),
      // A note (1.7, FO-2): the host's words on the event -- the reason a field
      // was changed -- in the comment's outline under the meta line, on any kind.
      note: text(item.note),
      actor: actorOf(item.actor),
      status: statusOf(item.status),
      icon: text(item.icon) || KIND_ICONS[kind] || '',
      href: text(item.href),
      changes: changesOf(item.changes ?? item.change),
      summary: text(item.summary),
      slot: text(item.slot),
      items: depth + 1 < MAX_DEPTH ? normalizeItems(item.items, seen, depth + 1) : [],
    });
  }
  return items;
}

/**
 * The events in runs of one calendar day (in `timeZone`, an IANA name, else
 * the reader's zone), in their order: [{day, at, items}]. An event without a
 * time joins the run before it; grouping none is one run with no day.
 */
export function groupByDay(items, {group = 'day', now = new Date(), timeZone = ''} = {}) {
  if (group !== 'day') return items.length ? [{day: null, at: null, items}] : [];
  const runs = [];
  for (const item of items) {
    const day = item.at ? calendarDayOffset(item.at, {now, timeZone}) : null;
    const last = runs[runs.length - 1];
    if (last && (day === null || day === last.day)) last.items.push(item);
    else runs.push({day, at: item.at, items: [item]});
  }
  return runs;
}

const ListTimelineElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
});

class SfListTimeline extends ListTimelineElement {
  constructor() {
    super();
    this._uid = `sf-list-timeline-${++sequence}`;
    this._timer = 0;
    this._opened = new Set();
    // The events whose sub-events are shown (C204 (2)), by id.
    this._unfolded = new Set();
    this._focusRun = null;
  }

  onConnected() {
    super.onConnected?.();
    this.syncTimer();
  }

  onDisconnected() {
    super.onDisconnected?.();
    this.stopTimer();
  }

  // The moment the day headings count from: the page's now, else the clock.
  get moment() {
    return toDate(text(this.now)) ?? new Date();
  }

  get list() {
    return normalizeItems(this.items);
  }

  // The zone the list is written in (time-zone, C183 (3); Larena msg-17f0adf3:
  // a History list said the reader's browser zone while its card said the
  // site's): a name the browser knows, else '' -- the reader's own zone.
  get zone() {
    return knownTimeZone(text(this.timeZone)) ? text(this.timeZone) : '';
  }

  // The days move at the list's midnight (its zone's, else the reader's): one
  // timer to it, with the day headings. The times are sf-time's, which keeps
  // its own clock.
  syncTimer() {
    this.stopTimer();
    if (!this.isConnected || toDate(text(this.now)) || this.group !== 'day' || !this.list.some((item) => item.at)) return;
    this._timer = setTimeout(() => {
      this._timer = 0;
      this.requestComponentUpdate('day');
    }, msUntilNextDay(new Date(), {timeZone: this.zone}) + 1000);
  }

  stopTimer() {
    if (this._timer) clearTimeout(this._timer);
    this._timer = 0;
  }

  // density is the page's since 1.1.0 (C22): compact still draws compact
  // until 2027-01-01, noted once in SF.deprecations.
  get compact() {
    if (this.density !== 'compact') return false;
    if (!this._densityNoted) {
      this._densityNoted = true;
      noteDeprecated({component: 'sf-list-timeline', kind: 'attribute', from: 'density', to: 'data-sf-density', since: '2026-11-10', remove_after: DENSITY_REMOVE_AFTER});
    }
    return true;
  }

  // A title link: the request first; not cancelled, the browser follows it.
  onNavigate(event, item) {
    if (event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const allowed = this.sfEmit('navigate', {id: item.id, href: item.href}, {cancelable: true});
    if (!allowed) event.preventDefault();
  }

  // «Показать ещё»: the request for the page after the last event shown.
  onMore() {
    if (this.loading) return;
    const list = this.list;
    this.sfEmit('load-more', {direction: 'after', after: list[list.length - 1]?.id ?? ''});
  }

  // «Ещё N»: the folded events shown in place, the focus on the first of them;
  // expand tells a host that loads a run lazily which run was opened.
  expand(fold) {
    this._opened.add(fold.key);
    this._focusRun = fold.key;
    this.sfEmit('expand', {run: fold.key, ids: fold.items.map((item) => item.id), count: fold.items.length});
    this.requestComponentUpdate('expand');
  }

  // An event's sub-events (C204 (2)): the disclosure shows them in place
  // under the event, or folds them again; the focus stays on the button.
  toggle(item) {
    if (this._unfolded.has(item.id)) this._unfolded.delete(item.id);
    else this._unfolded.add(item.id);
    this.requestComponentUpdate('toggle');
  }

  // What sf-time is asked for: the time under a day heading, auto without.
  timeFormatFor(grouped) {
    const asked = this.timeFormat;
    if (asked === 'relative') return 'relative';
    if (asked === 'exact') return grouped ? 'time' : 'datetime';
    return grouped ? 'time' : 'auto';
  }

  templateContext() {
    const now = this.moment;
    const list = this.list;
    const group = this.group === 'none' ? 'none' : 'day';
    const loading = Boolean(this.loading);
    const level = Math.min(6, Math.max(2, Math.trunc(Number(this.headingLevel)) || 3));
    const collapse = Math.max(0, Math.trunc(Number(this.collapse)));
    this.sfHostState('data-empty', list.length === 0);
    this.sfHostState('data-loading', loading);
    const decorate = (item) => ({
      ...item,
      // Sub-events (C204 (2)): folded until the disclosure is pressed; the
      // row says the host's summary, else «Ещё N событий».
      open: item.items.length > 0 && this._unfolded.has(item.id),
      summaryText: item.items.length
        ? item.summary || this.sfWord('run-events', {count: item.items.length, vars: {n: item.items.length}})
        : '',
      subSteps: item.items.some((one) => one.state),
      items: item.items.map(decorate),
      subId: `${this._uid}-sub-${item.id}`,
      // Host content under the event (C204 (3)): the slot the event names.
      slotted: Boolean(item.slot) && Boolean(this.hasSlotContent?.(item.slot)),
      iso: item.at ? item.at.toISOString() : '',
      tone: TONES[item.status] ?? 'neutral',
      // A step says its state, and its status when it has a tone (C61 round 4:
      // the status is drawn by colour only, so the words carry it too). A
      // step's status has words of its own (C61 round 5): «Пройдено, с
      // ошибкой», never the event word «Готово» after the state.
      statusWord: item.state
        ? [this.sfWord(`state-${item.state}`), TONES[item.status] ? this.sfWord(`step-status-${item.status}`) : ''].filter(Boolean).join(', ')
        : item.status === 'neutral' ? '' : this.sfWord(`status-${item.status}`),
    });
    const timeZone = this.zone;
    const runs = groupByDay(list, {group, now, timeZone}).map((run, at) => ({
      id: `${this._uid}-day-${at}`,
      day: run.day === null || !run.at ? '' : formatRelativeDay(run.at, {now, capital: true, node: this, timeZone,
        today: this.sfWord('today'), yesterday: this.sfWord('yesterday'), tomorrow: this.sfWord('tomorrow')}),
      date: run.day === 0 || run.day === -1 ? run.at.toISOString() : '',
      entries: foldRuns(run.items, {collapse, opened: this._opened}).map((entry) => (entry.fold
        ? {fold: {...entry.fold, text: this.sfWord(entry.fold.items.every((item) => item.changes.length) ? 'run-changes' : 'run-events', {count: entry.fold.items.length, vars: {n: entry.fold.items.length}})}}
        : {item: decorate(entry.item)})),
    }));
    return this.createTemplateContext({
      ...this.getPropsContext(),
      component: this,
      size: ['1/2', '1', '2'].includes(this.size) ? this.size : '1',
      compact: this.compact,
      group,
      level,
      label: this.label,
      runs,
      now: text(this.now),
      zone: timeZone,
      // itemFormat, not timeFormat: the time-format prop keeps its own value (auto) in the context.
      itemFormat: this.timeFormatFor(group === 'day'),
      sticky: Boolean(this.stickyHeadings),
      steps: list.some((item) => item.state),
      count: list.length,
      hasMore: Boolean(this.hasMore),
      loading,
      loadingText: this.sfWord('loading'),
      moreText: this.sfWord(loading ? 'loading' : 'more'),
      emptyText: this.emptyText,
      rootClass: this.getRootClass(),
    });
  }

  template() {
    return renderListTimelineTemplate(this.templateContext());
  }

  afterRender() {
    super.afterRender?.();
    this.syncTimer();
    if (this._focusRun) {
      const key = this._focusRun;
      this._focusRun = null;
      const first = [...this.querySelectorAll('.sf-list-timeline-item')].find((li) => li.dataset.id === key);
      if (first) {
        first.setAttribute('tabindex', '-1');
        first.focus({preventScroll: false});
      }
    }
  }
}

SfListTimeline.define('sf-list-timeline');

export {SfListTimeline, foldRuns};
