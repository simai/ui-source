// sf-cards: a list of record cards for a site -- news, articles, products
// (owner decision 2026-12-15, q-c34272f9e5, «согласен»; Larena request
// msg-c5ee58c6 item 2; study ui-control control/research/2026-12-13-site-cards,
// live https://ui-doc.test/proto/site-cards/):
//
//   <sf-cards label="Новости" items='[{"id":"n1","title":"…","url":"/news/1","image":{"src":"/1.jpg"},"date":"2026-12-12","badge":"Новое"}]'></sf-cards>
//   <sf-cards data-sf-source="news"></sf-cards>   <!-- an sf.data source -->
//
// A thin element: it turns records into plain markup -- a list of .sf-card
// cards, a picture (.sf-figure) at one ratio, the title as the card's one
// link, the text, and the date beside the badge at the bottom -- and draws
// the list's three other states: loading (sf-skeleton in the card's shape),
// empty (sf-empty-state) and a failed first read. Everything it draws is a
// Framework part, so the markup a server prints (its first paint, standard
// simai.smart-component 1.3.8 §5.4) is the same DOM and works without script.
// The end of the list is sf-pagination appearance="more" after it (owner
// decision C167 (1)), on the same sf.data binding with data-sf-for.
//
// The three owner choices of the study: the whole card opens the record
// through one link on its title, stretched over the card (nested controls
// stand above it); the badge sits at the bottom beside the date; the default
// picture ratio is 16:9.
import SfBaseElement from '../../core/js/smart-base';
import {elementFromManifest} from '../../core/js/element-manifest';
import {formatDate} from '../../core/js/format-date.js';
import {connectDeclared, followData} from '../../core/js/data/follow.mjs';
import {renderCardsTemplate} from './js/templates/default';
import {appendCards, cardsOf, dateOf, printedRecords, ratioOf, recordOf} from './js/cards.js';
import {cardsData} from './data.mjs';
import manifest from './component.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file.
import './scss/index.scss';

const CardsElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
});

const SIZES = new Set(['s', 'm', 'l']);
const own = (object, key) => Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);

class SfCards extends CardsElement {
  static get observedAttributes() {
    return [...new Set([...(super.observedAttributes || []), 'items'])];
  }

  constructor() {
    super();
    // The first read failed with nothing shown (loadFailed): {kind, text}.
    this._failure = null;
  }

  // items set as an attribute is read again on every change (the property
  // and the island win until the attribute changes after the first render).
  attributeChangedCallback(name, oldValue, newValue) {
    super.attributeChangedCallback?.(name, oldValue, newValue);
    if (name !== 'items' || oldValue === newValue) return;
    if (this._hasRendered && own(this.__sfManifestData, 'items')) delete this.__sfManifestData.items;
    this.tookCards();
    this.requestComponentUpdate('items');
  }

  // A server that printed the cards (the element's own markup, marked
  // data-sf-static) and gave no records -- no items attribute, no island, no
  // source -- has its printed records read back before the first render
  // replaces them: the drawn list is the printed one (no jump), and more
  // can be appended to it.
  connectedCallback() {
    if (this._printed === undefined) {
      const given = this.hasAttribute('items') || this.hasAttribute('data-sf-source') || own(this.__sfManifestData, 'items')
        || Boolean(this.querySelector(':scope > script[data-sf-settings]'));
      const printed = given ? [] : this.staticMarkup().flatMap((node) => printedRecords(node));
      this._printed = printed.length ? printed : null;
    }
    super.connectedCallback();
  }

  // An sf.data source named by data-sf-source (core/js/data/follow.mjs): the
  // records reach the cards through setItems; the properties path stays.
  onConnected() {
    super.onConnected?.();
    connectDeclared(this);
  }

  onDataConnected(binding, context) {
    followData(this, binding, context, cardsData);
  }

  // The cards, from the property or the island, else the items attribute.
  get cards() {
    const store = this.__sfManifestData;
    if (own(store, 'items')) return cardsOf(store.items);
    if (this.hasAttribute('items')) return cardsOf(this.getAttribute('items'));
    return this._printed ? cardsOf(this._printed) : [];
  }

  get cardSize() {
    const size = String(this.getAttribute('card-size') || '').toLowerCase();
    return SIZES.has(size) ? size : 'm';
  }

  // The card title's outline level, 2..6; 3 when the attribute says otherwise.
  get headingLevel() {
    const value = Number(this.getAttribute('heading-level'));
    return Number.isInteger(value) && value >= 2 && value <= 6 ? value : 3;
  }

  set headingLevel(value) {
    if (value === null || value === undefined || value === '') this.removeAttribute('heading-level');
    else this.setAttribute('heading-level', String(value));
  }

  // A list given (an empty one too) answers a read: its loading sign and its
  // failure go.
  tookCards() {
    this._failure = null;
    if (this.hasAttribute('loading')) this.removeAttribute('loading');
  }

  /** The whole list of records (the cards shape); answers a loading or a failed read. */
  setItems(first = []) {
    const items = Array.isArray(first) ? first : (Array.isArray(first?.items) ? first.items : []);
    this.items = items;
    this.tookCards();
    this.requestComponentUpdate('items');
    return {outcome: 'applied'};
  }

  /** Records after the shown ones («Показать ещё»): a repeated id keeps its first card. */
  appendItems(first = []) {
    const items = Array.isArray(first) ? first : (Array.isArray(first?.items) ? first.items : []);
    const shown = this.cards;
    const all = appendCards(shown, items);
    // Kept as the records were given: the shown ones as cards (their safe
    // form is a record of the shape too), the new ones as given.
    this.items = all.map((card) => recordOf(card));
    this.tookCards();
    this.requestComponentUpdate('items');
    return {outcome: 'applied', added: all.length - shown.length};
  }

  /**
   * The cards could not be loaded and show nothing: in place of the empty
   * state -- which says there is nothing -- a failure, as sf-list and
   * sf-gallery show it (C120 (3), (5)). kind error: «Повторить» asks again
   * (retry); no-access: forbidden; refused: the host's sentence alone.
   * Records given take it away.
   */
  loadFailed(first = {}, second = undefined) {
    const params = typeof first === 'string' ? {kind: first, text: second} : (first ?? {});
    const kind = ['error', 'no-access', 'refused'].includes(params.kind) ? params.kind : 'error';
    const text = typeof params.text === 'string' && params.text.trim() ? params.text.trim() : '';
    this._failure = {kind, text};
    if (this.hasAttribute('loading')) this.removeAttribute('loading');
    this.requestComponentUpdate('failure');
    return {outcome: 'applied'};
  }

  // A card's own button (an action without url): action {id, record}; a
  // link action is the browser's. The press never reaches the card's link.
  onCardAction(event, card, action) {
    event.stopPropagation();
    if (action.url) return;
    this.sfEmit('action', {id: action.id, record: card.id});
  }

  // «Повторить» of the failure state: retry, cancellable; the cards show
  // their loading sign until the host answers with records or load-failed.
  onStateAction(event) {
    event.stopPropagation();
    if (event.detail?.id !== 'retry' || !this._failure) return;
    if (!this.sfEmit('retry', {})) return;
    this._failure = null;
    this.setAttribute('loading', '');
    this.requestComponentUpdate('failure');
  }

  // A calendar day is written on its own day in every zone (UTC); a moment
  // on the reader's clock. Long form, in the page's language: «12 декабря
  // 2026 г.», «December 12, 2026».
  formatCardDate(shown) {
    return formatDate(shown.datetime, {date: 'long', timeZone: shown.day ? 'UTC' : '', node: this});
  }

  failureContext() {
    const failure = this._failure;
    if (!failure || this.hasAttribute('loading')) return null;
    return {
      kind: failure.kind === 'no-access' ? 'no-access' : 'error',
      heading: '',
      text: failure.text,
      // An error offers sf-empty-state's own «Повторить»; no access and the
      // host's sentence offer nothing to press.
      actions: failure.kind === 'error' ? undefined : [],
    };
  }

  templateContext() {
    const loading = this.hasAttribute('loading');
    const cards = loading ? [] : this.cards;
    const failure = cards.length ? null : this.failureContext();
    const layout = this.getAttribute('layout') === 'list' ? 'list' : 'grid';
    this.sfHostState('data-empty', !loading && !failure && !cards.length);
    return this.createTemplateContext({
      ...this.getPropsContext(),
      component: this,
      layout,
      cardSize: this.cardSize,
      ratio: ratioOf(this.getAttribute('ratio')),
      headingLevel: this.headingLevel,
      label: this.getAttribute('label') || '',
      emptyHeading: this.getAttribute('empty-heading') || '',
      emptyText: this.getAttribute('empty-text') || '',
      emptyIcon: this.getAttribute('empty-icon') || '',
      cards,
      loading,
      failure,
      dateOf,
      formatDate: (shown) => this.formatCardDate(shown),
      words: {loading: this.sfWord('loading-text')},
      rootClass: this.getRootClass(),
    });
  }

  template() {
    return renderCardsTemplate(this.templateContext());
  }
}

SfCards.define('sf-cards');

export {SfCards};
