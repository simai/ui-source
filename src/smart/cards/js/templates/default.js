import {html, nothing} from 'lit';
import {unsafeStatic, html as staticHtml} from 'lit/static-html.js';
import {ratioClass, pictureBox, LOADING_CARDS} from '../cards.js';

// sf-cards' markup (scss/ draws it): a list of cards, the same DOM a server
// prints (standard simai.smart-component 1.3.8 §5.4), so the first paint and
// the drawn list are one picture.
//
//   <ul class="sf-cards sf-cards--grid sf-cards--size-m" role="list">
//     <li class="sf-cards-item">
//       <article class="sf-card sf-cards-card">
//         <figure class="sf-figure sf-figure--ratio-16x9 sf-cards-figure">…<img alt=""></figure>
//         <h3 class="sf-cards-title"><a class="sf-cards-link" href="…">Title</a></h3>
//         <p class="sf-cards-text">…</p>
//         <p class="sf-cards-meta"><time datetime="…">…</time><sf-badge …></sf-badge></p>
//       </article>
//     </li>
//   </ul>
//
// One link per card, on its title (owner choice 2026-12-15, study question
// 2): the link's ::after is stretched over the card by the sheet, so a press
// anywhere on the card opens the record, a screen reader reads the title as
// the link's name, and Tab stops once per card. The badge stands at the
// bottom beside the date (choice 3). The picture is decorative (alt "" unless
// the record gives one) and first, so it reaches the card's top edge (C188 (2)).
// role="list" keeps the list a list where list-style none takes the role away
// (Safari).

const classes = (...names) => names.filter(Boolean).join(' ');

function figure(context, image) {
  const box = pictureBox(image, context.ratio);
  return html`<figure class=${classes('sf-figure', ratioClass(context.ratio), 'sf-cards-figure')}><div class="sf-figure-media"><img
    src=${image.src} alt=${image.alt ?? ''} width=${box ? String(box.width) : nothing} height=${box ? String(box.height) : nothing}
    loading="lazy" decoding="async"></div></figure>`;
}

function date(context, card) {
  const shown = context.dateOf(card.date);
  if (!shown) return nothing;
  if (!shown.datetime) return html`<span class="sf-cards-date">${shown.text}</span>`;
  return html`<time class="sf-cards-date" datetime=${shown.datetime}>${context.formatDate(shown)}</time>`;
}

function card(context, item) {
  const heading = unsafeStatic(`h${context.headingLevel}`);
  const title = item.url
    ? html`<a class="sf-cards-link" href=${item.url}>${item.title}</a>`
    : item.title;
  const meta = item.date || item.badge
    ? html`<p class="sf-cards-meta">${date(context, item)}${item.badge
      ? html`<sf-badge class="sf-cards-badge" text=${item.badge.text} appearance="tonal" scheme=${item.badge.scheme} status=${item.badge.status || nothing} size="1/2"></sf-badge>`
      : nothing}</p>`
    : nothing;
  // The card's own controls, the .sf-actions row at its foot (C188 (1)):
  // sf-button 1/2 outline (C188 (4)), the main one first in the primary
  // colour, the others on-surface; a link opens its own
  // address, a button sends the cards' action event. They stand above the
  // stretched title link (the sheet lifts them), so a press on one is its own;
  // the row's free area lets the press through to the link (desk return R1).
  const actions = item.actions?.length
    ? html`<div class="sf-actions sf-cards-actions">${item.actions.map((action, index) => html`<sf-button class="sf-cards-action" size="1/2"
        appearance="outline" scheme=${index === 0 ? 'primary' : 'on-surface'} text=${action.text}
        icon=${action.icon || nothing} href=${action.url || nothing} data-action=${action.id}
        @click=${(event) => context.component.onCardAction(event, item, action)}></sf-button>`)}</div>`
    : nothing;
  return html`<li class="sf-cards-item" data-sf-record=${item.id}><article class=${classes('sf-card', 'sf-cards-card', item.url ? 'sf-cards-card--link' : '')}>${item.image ? figure(context, item.image) : nothing}${staticHtml`<${heading} class="sf-cards-title">${title}</${heading}>`}${item.text
    ? html`<p class="sf-cards-text">${item.text}</p>`
    : nothing}${meta}${actions}</article></li>`;
}

// The loading card has the card's parts in their places (C130, C454): the
// picture's frame at the list's ratio, the title's line, two lines of text
// and the date's line, each a placeholder of its own size.
function placeholder(context) {
  const ratio = ratioClass(context.ratio);
  return html`<li class="sf-cards-item" aria-hidden="true"><div class="sf-card sf-cards-card sf-cards-card--loading">${ratio
    ? html`<figure class="sf-figure ${ratio} sf-cards-figure"><div class="sf-figure-media"><sf-skeleton class="sf-cards-placeholder-media" kind="rounded" width="100%" height="100%"></sf-skeleton></div></figure>`
    : nothing}<sf-skeleton class="sf-cards-placeholder-title" kind="text" width="80%"></sf-skeleton><sf-skeleton
    class="sf-cards-placeholder-text" kind="text" count="2" width="100%, 60%"></sf-skeleton><sf-skeleton
    class="sf-cards-placeholder-meta" kind="text" size="1/2" width="40%"></sf-skeleton></div></li>`;
}

function list(context, body, busy = false) {
  return html`<ul class=${classes('sf-cards', `sf-cards--${context.layout}`, `sf-cards--size-${context.cardSize}`, context.rootClass)} role="list"
    aria-label=${context.label || nothing} aria-busy=${busy ? 'true' : nothing}>${body}</ul>`;
}

export function renderCardsTemplate(context) {
  const {component} = context;
  if (context.loading) {
    return html`${list(context, Array.from({length: LOADING_CARDS}, () => placeholder(context)), true)}<span class="sf-cards-status sr-only" role="status">${context.words.loading}</span>`;
  }
  // The first read failed with nothing shown (an sf.data source, or the
  // host's load-failed): sf-empty-state's error, no access or the host's
  // sentence, as sf-list and sf-gallery say it (C120 (3), (5)).
  if (context.failure) {
    return html`<div class=${classes('sf-cards-empty', 'sf-cards-failure', context.rootClass)}><sf-empty-state kind=${context.failure.kind}
      heading-level=${String(context.headingLevel)} heading=${context.failure.heading || nothing} text=${context.failure.text || nothing}
      .actions=${context.failure.actions}
      @sf-empty-state-action=${(event) => component.onStateAction(event)}></sf-empty-state></div>`;
  }
  if (!context.cards.length) {
    return html`<div class=${classes('sf-cards-empty', context.rootClass)}><sf-empty-state kind="no-data" heading-level=${String(context.headingLevel)}
      icon=${context.emptyIcon || nothing} heading=${context.emptyHeading || nothing} text=${context.emptyText || nothing}></sf-empty-state></div>`;
  }
  return list(context, context.cards.map((item) => card(context, item)));
}
