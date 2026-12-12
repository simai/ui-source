import {html, nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {LEVEL_LIMIT, badgeCount} from '../../items.mjs';

function joinClasses(...tokens) {
  return tokens.flat().filter(Boolean).join(' ');
}

// The class menu's level classes: four levels, a deeper one drawn as the
// fourth.
const levelClass = (level) => `sf-menu-element--level-${Math.min(Math.max(level, 1), LEVEL_LIMIT)}`;

// The glyph the class runtime writes on a branch: a top-level panel of a row
// opens below it (down, up when open); a deeper panel of a row opens to the
// side and its glyph is always › (inline end; mirrored in RTL only): the
// panel's side follows the room, the glyph never turns (C30, R059); a
// column's branch opens in place (right, down when open).
function branchGlyph(context, level, open) {
  if (context.flyouts && level === 1) return open ? 'keyboard_arrow_up' : 'keyboard_arrow_down';
  if (context.flyouts) return 'chevron_right';
  return open ? 'keyboard_arrow_down' : 'chevron_right';
}

// A count is the class counter: a .sf-badge with data-count, which the badges
// runtime caps at 99+, hides at 0 and names after the label. Any other badge
// is a short label in the same place. Each names its look (owner decision C140
// (3)): a count is a quantity, grey tonal, unless the item's status is error --
// then it is the attention count, the one filled look, red; a label is grey
// tonal. Both drew the badge without a look, the dark grey fill. In the rail
// the count sits on the icon as an anchored badge, red, as before.
const ATTENTION = 'sf-badge--main sf-badge--error';
const QUANTITY = 'sf-badge--tonal sf-badge--neutral';

function renderBadge(item) {
  if (!item.badge) return nothing;
  const count = badgeCount(item.badge);
  return count !== null
    ? html`<span class=${`sf-badge ${item.status === 'error' ? ATTENTION : QUANTITY}`} data-count=${count}></span>`
    : html`<span class="sf-badge sf-badge--tonal sf-badge--neutral sf-badge--tight">${item.badge}</span>`;
}

// An item's status: the class dot of its tone at the row's end, before the
// counter, and its word in the link's name («Адрес, внимание»), out of sight.
function renderStatus(context, item) {
  if (!item.status) return nothing;
  return html`<span class=${`sf-dot sf-dot--size-1/2 sf-dot--${item.status}`} aria-hidden="true"><span class="sf-dot-item"></span></span><span class="sf-menu-element-status">${context.statusWord(item.status)}</span>`;
}

// A link that leaves the site (C30 amended, R071): ↗ at the row's end, and
// in the link's name, out of sight, that it opens in a new tab when it does.
function renderExternal(context, item) {
  if (!item.external) return nothing;
  return html`<i class="sf-icon sf-menu-element-external" aria-hidden="true">arrow_outward</i>${item.target === '_blank' ? html`<span class="sf-menu-element-status">${context.newTabWords}</span>` : nothing}`;
}

// The icon slot: the item's icon; in a rail a first-level item without one
// shows its first letter, so the rail stays one width (C436 R15). A top row
// draws no first-level icon (R5).
function renderIcon(context, item, level) {
  if (level === 1 && context.flyouts && context.rowIcons === false) return nothing;
  if (item.icon) return html`<i class="sf-icon sf-menu-element-icon" aria-hidden="true">${item.icon}</i>`;
  if (level === 1 && context.letters && context.railRow) {
    return html`<span class="sf-menu-element-icon sf-smart-menu-letter" aria-hidden="true">${Array.from(String(item.label || '').trim())[0] || ''}</span>`;
  }
  return nothing;
}

// What a row holds, in the class order: an icon, the words, a status dot and a
// counter.
function renderWrapContent(context, item, level = 0) {
  return html`${renderIcon(context, item, level)}<span class="sf-menu-element-text">${item.label}</span>${renderStatus(context, item)}${renderBadge(item)}${renderExternal(context, item)}`;
}

// A link's own target: rel noopener for a new tab.
const targetOf = (item) => item.target || nothing;
const relOf = (item) => (item.target === '_blank' ? 'noopener' : nothing);

const renderWrap = (context, item, level = 0) => html`<span class="sf-menu-element-wrap">${renderWrapContent(context, item, level)}</span>`;

// The branch's disclosure glyph as the class draws it inside a button row: an
// icon-button box hidden from assistive technology, the button being the row.
const renderTrailing = (glyph) => html`<span class="sf-icon-button" aria-hidden="true"><span class="sf-icon" aria-hidden="true">${glyph}</span></span>`;

// A first-level item a row with overflow more shows in its «Ещё» panel stays
// in the row as a placeholder, hidden: the same row, so its width is measured
// as it would be drawn, without the names and the controls of the real one.
function renderRow(context, item, level, branch, open, submenuId, placeholder = false) {
  const current = context.currentId === item.id;
  const own = (value) => (placeholder ? nothing : value);
  // A row with items under it that holds the current page and shows no list
  // -- a closed branch, a rail row -- takes the class menu's bar (C23).
  // In a row every level keeps the mark while its panel is open: the panel
  // is over the page, not the row, and an open path row keeps its medium
  // label and primary › on the select plate (C30, R057).
  const holds = item.children.length > 0 && context.holding.has(item.id) && (!open || context.flyouts);
  const classes = joinClasses(
    'sf-menu-element',
    levelClass(level),
    branch ? 'sf-menu-element--has-submenu' : '',
    open ? 'open' : '',
    holds ? 'sf-menu-element--holds-current' : '',
    item.disabled ? 'disabled' : '',
  );
  const linked = Boolean(item.href) && !item.disabled;
  // A rail row is its icon alone: its name -- with its status and count
  // words -- is the Framework's tooltip beside it on hover, keyboard focus
  // and a long press (C59 timing, as the admin set's rail, C320; group build
  // 21), through the icon buttons' shared name tooltip (data-sf-name-tip).
  const tip = context.nameTips && context.railRow && !placeholder ? (context.side === 'end' ? 'inline-start' : 'inline-end') : nothing;

  if (!branch) {
    // A destination is a link; an unavailable one keeps its place as a link
    // without an address, out of the tab order. A row without an address is
    // words in the row's place.
    if (linked) {
      return html`<a class=${classes} href=${item.href} aria-current=${current ? 'page' : nothing}
                     target=${targetOf(item)} rel=${relOf(item)}
                     data-sf-menu-link=${own(item.id)} data-sf-name-tip=${tip}>${renderWrap(context, item, level)}</a>`;
    }
    if (item.disabled) return html`<a class=${classes} aria-disabled="true">${renderWrap(context, item, level)}</a>`;
    return html`<span class=${classes} aria-current=${current ? 'page' : nothing} data-sf-name-tip=${tip}>${renderWrap(context, item, level)}</span>`;
  }

  const glyph = branchGlyph(context, level, open);
  // A branch that is also a destination: the link and the disclosure button
  // are siblings inside the row, as the class menu documents.
  if (item.href) {
    return html`<div class=${classes}>
      ${linked
        ? html`<a class="sf-menu-element-wrap" href=${item.href} aria-current=${current ? 'page' : nothing}
                  target=${targetOf(item)} rel=${relOf(item)}
                  data-sf-menu-link=${own(item.id)}>${renderWrapContent(context, item, level)}</a>`
        : html`<a class="sf-menu-element-wrap" aria-disabled="true">${renderWrapContent(context, item, level)}</a>`}
      <button class="sf-icon-button" type="button" aria-expanded=${open ? 'true' : 'false'} aria-controls=${own(submenuId)}
              aria-label=${context.subsectionsName(item.label)} ?disabled=${item.disabled}
              data-sf-menu-toggle=${own(item.id)}><span class="sf-icon" aria-hidden="true">${glyph}</span></button>
    </div>`;
  }
  // «Ещё» holding the current page (keep-current false, or a current
  // section too wide to stay beside it) says so in its name as well as by
  // its mark: «Ещё, содержит текущую страницу» (C371).
  const named = holds && item.id === context.moreId && context.holdsCurrentName ? context.holdsCurrentName(item.label) : nothing;
  return html`<button class=${classes} type="button" aria-expanded=${open ? 'true' : 'false'} aria-controls=${own(submenuId)}
                      aria-label=${own(named)}
                      ?disabled=${item.disabled} data-sf-menu-toggle=${own(item.id)}>${renderWrap(context, item, level)}${renderTrailing(glyph)}</button>`;
}

// A rail root (first-level rail or overlay, C436): a link, or -- with
// children -- a button that opens its flyout (rail) or the overlay with the
// focus on its row (overlay). The same markup in both, so a touch that turns
// the overlay into the rail (R14) presses the same element.
function renderRailItem(context, item) {
  const branch = item.children.length > 0;
  const ctx = {...context, railRow: true};
  // The tablet stand-in (renderTabletStandIn) draws the same rows without
  // the hooks the element's code finds its own rows by.
  const own = (value) => (context.standIn ? nothing : value);
  if (!branch) {
    return html`<li class="sf-menu-item" data-sf-menu-item=${own(item.id)} data-sf-menu-level="1">${renderRow(ctx, item, 1, false, false, '', Boolean(context.standIn))}</li>`;
  }
  const current = context.currentId === item.id;
  const holds = context.holding.has(item.id);
  const open = context.railFlyouts ? context.flyoutId === item.id : context.overlayOpen;
  const controls = context.railFlyouts ? `${context.id}--flyout-${context.domId(item.id)}` : `${context.id}--overlay`;
  const tip = context.nameTips ? (context.side === 'end' ? 'inline-start' : 'inline-end') : nothing;
  const classes = joinClasses('sf-menu-element', 'sf-menu-element--level-1', 'sf-menu-element--has-submenu', open ? 'open' : '',
    holds && !current ? 'sf-menu-element--holds-current' : '', item.disabled ? 'disabled' : '');
  return html`<li class=${joinClasses('sf-menu-item', 'sf-menu-item--has-submenu', open ? 'open' : '')} data-sf-menu-item=${own(item.id)} data-sf-menu-level="1">
    <button class=${classes} type="button" aria-expanded=${open ? 'true' : 'false'} aria-controls=${own(controls)}
            aria-current=${current ? 'page' : nothing} ?disabled=${item.disabled}
            data-sf-menu-rail-root=${own(item.id)} data-sf-name-tip=${own(tip)}>${renderWrap(ctx, item, 1)}</button>
  </li>`;
}

// A drill root (branches="drill", C436): a button that goes inside the root.
function renderDrillRoot(context, item) {
  const holds = context.holding.has(item.id);
  const classes = joinClasses('sf-menu-element', 'sf-menu-element--level-1', 'sf-menu-element--has-submenu',
    holds ? 'sf-menu-element--holds-current' : '', item.disabled ? 'disabled' : '');
  return html`<li class="sf-menu-item sf-menu-item--has-submenu" data-sf-menu-item=${item.id} data-sf-menu-level="1">
    <button class=${classes} type="button" ?disabled=${item.disabled} data-sf-menu-drill=${item.id}>${renderWrap(context, item, 1)}${renderTrailing('chevron_right')}</button>
  </li>`;
}

// Inside a drilled root: «Назад», the root's own page, then its children.
function renderDrilled(context, root) {
  return html`
    <li class="sf-menu-item" data-sf-menu-back-row>
      <button class="sf-menu-element sf-menu-element--level-1" type="button" data-sf-menu-back>
        <span class="sf-menu-element-wrap"><i class="sf-icon sf-menu-element-icon" aria-hidden="true" data-sf-icon-mirror>arrow_back</i><span class="sf-menu-element-text">${context.backWords}</span></span>
      </button>
    </li>
    ${root.href ? html`<li class="sf-menu-item" data-sf-menu-item=${root.id} data-sf-menu-level="1">${renderRow(context, {...root, children: []}, 1, false, false, '')}</li>` : nothing}
    ${renderItems({...context, inDrill: true}, root.children, 1)}
  `;
}

// A region's own row: a link, or the words of an item without an address, in
// the class row of its place (head, link or small link).
function renderRegionLink(context, item, part) {
  const current = context.currentId === item.id;
  const classes = joinClasses('sf-menu-element', `sf-menu-region-${part}`, item.disabled ? 'disabled' : '');
  if (item.href && !item.disabled) {
    return html`<a class=${classes} href=${item.href} aria-current=${current ? 'page' : nothing}
                   data-sf-menu-link=${item.id}>${renderWrap(context, item)}</a>`;
  }
  return html`<span class=${classes} aria-disabled=${item.disabled ? 'true' : nothing}>${renderWrap(context, item)}</span>`;
}

// The region a row's branch opens without a template of its own: a column per
// child that has children of its own -- its row the column's head, its
// children the links, their children the small links under each -- and the
// children without any in a line under the columns.
function renderRegionColumns(context, item) {
  const columns = item.children.filter((child) => child.children.length);
  const loose = item.children.filter((child) => !child.children.length);
  return html`
    ${columns.length ? html`<div class="sf-menu-region-columns">${repeat(columns, (column) => column.id, (column) => html`
      <div class="sf-menu-region-column">
        ${renderRegionLink(context, column, 'head')}
        <ul class="sf-menu-region-list">${repeat(column.children, (child) => child.id, (child) => html`
          <li>${renderRegionLink(context, child, 'link')}${child.children.length
            ? html`<ul class="sf-menu-region-list sf-menu-region-list--small">${repeat(child.children, (small) => small.id, (small) => html`<li>${renderRegionLink(context, small, 'small')}</li>`)}</ul>`
            : nothing}</li>`)}
        </ul>
      </div>`)}</div>` : nothing}
    ${loose.length ? html`<ul class="sf-menu-region-list sf-menu-region-foot">
      ${repeat(loose, (child) => child.id, (child) => html`<li>${renderRegionLink(context, child, 'link')}</li>`)}
    </ul>` : nothing}
  `;
}

// A row's first-level branch with a region (a mega menu): a panel as wide as
// the header under it, holding the template the host wrote for it -- any
// markup -- or the item's children as columns.
function renderRegion(context, item, open, submenuId) {
  const content = context.regionContent(item.region);
  return html`<div class=${joinClasses('sf-menu-region', content ? 'sf-menu-region--template' : '')} id=${submenuId}
                   role="group" aria-label=${item.label} data-sf-menu-region=${item.region} ?hidden=${!open}>
    ${content || renderRegionColumns(context, item)}
  </div>`;
}

function renderItem(context, item, level) {
  const branch = item.children.length > 0;
  if (branch && level === 1 && context.drill && !context.flyouts && !context.inDrill) return renderDrillRoot(context, item);
  // A first-level item of a row that went to «Ещё»: its placeholder.
  if (level === 1 && context.hidden.has(item.id)) {
    return html`
      <li class=${joinClasses('sf-menu-item', branch ? 'sf-menu-item--has-submenu' : '')} hidden inert
          data-sf-menu-placeholder=${item.id} data-sf-menu-level="1">
        ${renderRow(context, item, level, branch, false, '', true)}
      </li>
    `;
  }
  const open = branch && context.open.has(item.id);
  const submenuId = `${context.id}--menu-${context.domId(item.id)}`;
  const region = branch && context.flyouts && level === 1 && item.region;
  // The «Ещё» branch draws the items that left the row as rows of its panel:
  // the second level, so their branches open to the side.
  const more = item.id === context.moreId;
  return html`
    <li class=${joinClasses('sf-menu-item', branch ? 'sf-menu-item--has-submenu' : '', open ? 'open' : '',
      region ? 'sf-menu-item--has-region' : '', more ? 'sf-menu-item--more' : '')}
        data-sf-menu-item=${item.id} data-sf-menu-level=${level} ?hidden=${more && !context.moreShown}>
      ${renderRow(context, item, level, more || branch, open, submenuId)}
      ${!branch && !more
        ? nothing
        : region
          ? renderRegion(context, item, open, submenuId)
          : html`<ul class="sf-menu" id=${submenuId} ?hidden=${!open}>${renderItems(context, item.children, level + 1)}</ul>`}
    </li>
  `;
}

// A group of a column: its heading -- words, or the button that opens and
// closes it when it is collapsible -- over a list of first-level rows that the
// heading names.
function renderGroup(context, item) {
  const open = context.open.has(item.id);
  const listId = `${context.id}--menu-${context.domId(item.id)}`;
  const headingId = `${listId}-heading`;
  const heading = item.collapsible
    ? html`<button class="sf-menu-group-heading" type="button" id=${headingId}
                   aria-expanded=${open ? 'true' : 'false'} aria-controls=${listId}
                   ?disabled=${item.disabled} data-sf-menu-toggle=${item.id}>
        <span class="sf-menu-group-label">${item.label}</span>${renderStatus(context, item)}${renderBadge(item)}
        <span class="sf-icon" aria-hidden="true">${open ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}</span>
      </button>`
    : html`<span class="sf-menu-group-heading" id=${headingId}>
        <span class="sf-menu-group-label">${item.label}</span>${renderStatus(context, item)}${renderBadge(item)}
      </span>`;
  return html`
    <li class=${joinClasses('sf-menu-item', 'sf-menu-item--group', open ? 'open' : '')}
        data-sf-menu-item=${item.id} data-sf-menu-group>
      ${heading}
      <ul class="sf-menu" id=${listId} aria-labelledby=${headingId} ?hidden=${!open}>${renderItems(context, item.children, 1)}</ul>
    </li>
  `;
}

function renderItems(context, items, level) {
  return repeat(items, (item) => item.id, (item) => (item.group ? renderGroup(context, item) : renderItem(context, item, level)));
}

// The button a row that does not fit becomes: a class menu row (a size 1
// control, as every row), the menu glyph and its words, the disclosure glyph
// at its end.
// A selector (collapse narrow) shows the current item instead -- its icon and
// words -- and is named by the menu and that item: «Разделы: Адрес».
// The phone's stand-in (C436 section 10): the same button in a menu that
// becomes a drawer below md, printed last in the nav, out of the tab order
// and of the accessibility tree, drawn only by the printed markup's phone
// rule, so the printed page shows the button there before the script runs.
// The live element never uses it.
function renderPhoneStandIn(context) {
  if (!context.adapts.includes('phone')) return nothing;
  return html`<button class="sf-menu-element sf-menu-element--level-1 sf-menu-element--has-submenu sf-smart-menu-toggle" type="button" tabindex="-1" aria-hidden="true" data-sf-menu-phone-toggle>
    <span class="sf-menu-element-wrap"><i class="sf-icon sf-menu-element-icon" aria-hidden="true">menu</i><span class="sf-menu-element-text">${context.toggleLabel}</span></span>
    ${renderTrailing('keyboard_arrow_down')}
  </button>`;
}

// The tablet's stand-in (C436 section 10, GB22 return R1): a column that
// becomes the overlay rail at the tablet step prints that rail -- its rows
// and its pin button, drawn by the rail's own renderers from the view
// resolved for that step -- after its pin, without the hooks the element's
// code finds its rows by. It is drawn only when the first-paint snapshot
// asks for printed stand-ins (SF_BOOT_CONFIG.printStandIns), so a live page
// never carries it; in the static markup it is display none but under the
// tablet rule, which shows it in the column's place and hides the column:
// there it is the menu a person reads and tabs through before the script,
// and it is the rail the element draws at that step.
function renderTabletStandIn(context) {
  const tablet = context.tablet;
  if (!tablet) return nothing;
  const ctx = {
    ...context, standIn: true, rail: true, flyouts: false, railFlyouts: false, overlayOpen: false, flyoutId: '',
    nameTips: false, letters: tablet.letters, rowIcons: tablet.rowIcons, pin: tablet.pin, side: tablet.side,
  };
  const classes = joinClasses('sf-menu', 'sf-menu--rail', 'sf-menu--compact', tablet.bordered ? 'sf-menu--bordered' : '');
  return html`<ul class=${classes} data-sf-menu-tablet>
    ${repeat(tablet.items, (item) => item.id, (item) => renderRailItem(ctx, item))}
  </ul>${renderPin(ctx)}`;
}

function renderPanelToggle(context) {
  const open = context.panelOpen;
  const selected = context.selector ? context.selectedItem : null;
  const icon = selected ? selected.icon : 'menu';
  return html`<button class=${joinClasses('sf-menu-element', 'sf-menu-element--level-1', 'sf-menu-element--has-submenu', 'sf-smart-menu-toggle', open ? 'open' : '')}
                      type="button" aria-expanded=${open ? 'true' : 'false'} aria-controls=${`${context.id}--list`}
                      aria-label=${selected ? `${context.label || context.toggleLabel}: ${selected.label}` : nothing}
                      data-sf-menu-panel-toggle>
    <span class="sf-menu-element-wrap">${icon ? html`<i class="sf-icon sf-menu-element-icon" aria-hidden="true">${icon}</i>` : nothing}<span class="sf-menu-element-text">${selected ? selected.label : context.toggleLabel}</span></span>
    ${renderTrailing(open ? 'keyboard_arrow_up' : 'keyboard_arrow_down')}
  </button>`;
}

// A column's search (C30 amended, R071 a): a field over the rows -- the
// Framework's sf-input, filled and rounded, its magnifier over the rows'
// icons (C06) -- and a polite live region that says how many matched. The
// field stands still; the rows under it scroll.
function renderSearch(context) {
  return html`<div class="sf-smart-menu-search">
    <sf-input class="sf-smart-menu-search-field" input-type="search" appearance="filled" radius="rounded" icon-start="search"
              placeholder=${context.searchPlaceholder} aria-label=${context.searchPlaceholder}
              autocomplete="off" data-sf-menu-search></sf-input>
    <span class="sf-menu-element-status" role="status" aria-live="polite" aria-atomic="true">${context.searchStatus}</span>
  </div>`;
}

// The class markup inside a named <nav>: ul.sf-menu > li.sf-menu-item > the
// row and the nested ul.sf-menu. The whole of it carries data-sf-menu-owned,
// so the class runtime, loaded beside it for the sheet, leaves it to the
// element.
// The class preset an appearance draws. default is the C30 site menu (owner
// decisions C23, C30): a column or a row of rows with no frame, the current
// page filled in a column and the 2 px line in a header row -- the navigation
// preset. The class menu's framed rows stay a class preset for class markup;
// no kind of sf-menu C30 names draws them, and they marked no current page.
const presentation = (appearance) => (appearance === 'default' ? 'navigation' : appearance);

// The rows of a column: the items, or inside a drilled root its rows.
function renderColumnRows(context, items) {
  if (context.drill && context.drillItem) return renderDrilled(context, context.drillItem);
  return renderItems(context, items, 1);
}

// The class of the column a view draws (C30 navigation look, the bordered
// frame), without the row's classes.
function columnClasses(context, extra = '') {
  return joinClasses('sf-menu', `sf-menu--${presentation(context.appearance)}`, context.bordered ? 'sf-menu--bordered' : '', extra);
}

// The overlay (first-level="overlay", C436): the expanded first level drawn
// over the content in the top layer. Its rows are drawn while it is open.
function renderOverlay(context) {
  return html`<div class="sf-smart-menu-layer sf-smart-menu-overlay" id=${`${context.id}--overlay`} data-sf-menu-overlay
                   data-side=${context.side} ?hidden=${!context.overlayOpen}>
    ${context.overlayOpen ? html`<ul class=${columnClasses(context)}>${renderColumnRows(context, context.columnItems)}</ul>` : nothing}
  </div>`;
}

// A rail root's flyout (R7): a group named by its root, the root's own page
// first, its children under it (deeper levels in place).
function renderFlyouts(context) {
  return repeat(context.items.filter((item) => item.children.length), (item) => item.id, (item) => {
    const open = context.flyoutId === item.id;
    return html`<ul class=${columnClasses(context, 'sf-smart-menu-layer sf-smart-menu-flyout')} id=${`${context.id}--flyout-${context.domId(item.id)}`}
                    role="group" aria-label=${item.label} data-sf-menu-flyout=${item.id} data-side=${context.side} ?hidden=${!open}>
      ${open ? html`${item.href ? html`<li class="sf-menu-item" data-sf-menu-item=${`${item.id}`} data-sf-menu-level="1">${renderRow(context, {...item, children: []}, 1, false, false, '')}</li>` : nothing}${renderItems(context, item.children, 1)}` : nothing}
    </ul>`;
  });
}

// The drawer (R11, R13): a modal layer from the menu's side edge; the first
// level expanded, branches drill or in place. Its rows are drawn while open.
function renderDrawer(context) {
  return html`<div class="sf-smart-menu-drawer" data-sf-menu-drawer data-side=${context.side} ?hidden=${!context.panelOpen}>
    <div class="sf-smart-menu-drawer-scrim" data-sf-menu-scrim></div>
    <div class="sf-smart-menu-drawer-panel" id=${`${context.id}--list`} role="dialog" aria-modal="true" aria-label=${context.label || context.toggleLabel} tabindex="-1" ?hidden=${!context.panelOpen}>
      ${context.panelOpen ? html`<ul class=${columnClasses(context)}>${renderColumnRows(context, context.columnItems)}</ul>${renderBlankState(context)}` : nothing}
    </div>
  </div>`;
}

// The pin button (C436 section 6): the same as Cmd/Ctrl+B, aria-pressed while
// the menu stands in its other form. A row of the menu's own look.
function renderPin(context) {
  const pin = context.pin;
  if (!pin) return nothing;
  const glyph = pin.expanded ? 'left_panel_close' : 'left_panel_open';
  const standIn = Boolean(context.standIn);
  return html`<ul class=${joinClasses('sf-menu', context.rail ? 'sf-menu--rail' : `sf-menu--${presentation(context.appearance)}`, 'sf-smart-menu-pin')}
                  data-sf-menu-tablet=${standIn ? '' : nothing}>
    <li class="sf-menu-item">
      <button class="sf-menu-element sf-menu-element--level-1" type="button" aria-pressed=${pin.pressed ? 'true' : 'false'} ?data-sf-menu-pin=${!standIn}
              data-sf-name-tip=${context.rail && !standIn ? (context.side === 'end' ? 'inline-start' : 'inline-end') : nothing}>
        <span class="sf-menu-element-wrap"><i class="sf-icon sf-menu-element-icon" aria-hidden="true" data-sf-icon-mirror>${glyph}</i><span class="sf-menu-element-text">${pin.label}</span></span>
      </button>
    </li>
  </ul>`;
}

// A menu with no items yet (1.18.0): its first read on its way -- one line,
// the spinner and «Загружаю меню» (sf-empty-state processing, inline) -- or
// the failure of that read: the error line with «Повторить», no access, or
// the host's sentence (sf-empty-state inline, as sf-search draws it, C120
// (3), (5)). The inline form is the one a menu holds: one line, no heading.
function renderBlankState(context) {
  const state = context.blankState;
  if (!state) return nothing;
  return html`<div class="sf-smart-menu-state" aria-busy=${state.loading ? 'true' : nothing}>${state.loading
    ? html`<sf-empty-state kind="processing" layout="inline" size="1/2" text=${state.line}></sf-empty-state>`
    : html`<sf-empty-state kind=${state.kind} layout="inline" size="1/2" text=${state.line || nothing}
          .actions=${state.actions}
          @sf-empty-state-action=${(event) => context.component.onStateAction(event)}></sf-empty-state>`}</div>`;
}

export function renderMenuTemplate(context) {
  if (context.drawer) {
    return html`
      <nav class=${joinClasses('sf-smart-menu', 'sf-smart-menu--collapsed', 'sf-smart-menu--drawer', context.rootClass)}
           style=${context.rootStyle || nothing}
           aria-label=${context.label || nothing}
           data-orientation="vertical"
           data-sf-menu-owned>
        ${renderPanelToggle(context)}
        ${renderDrawer(context)}
      </nav>
    `;
  }
  if (context.rail) {
    const railClasses = joinClasses('sf-menu', 'sf-menu--rail', 'sf-menu--compact', context.bordered ? 'sf-menu--bordered' : '');
    return html`
      <nav class=${joinClasses('sf-smart-menu', 'sf-smart-menu--rail', context.rootClass)}
           style=${context.rootStyle || nothing}
           aria-label=${context.label || nothing}
           data-orientation="vertical"
           data-sf-menu-adapts=${context.adapts.join(' ') || nothing}
           data-sf-menu-owned>
        <ul class=${railClasses} id=${`${context.id}--list`} data-sf-menu-rail>
          ${repeat(context.items, (item) => item.id, (item) => renderRailItem(context, item))}
        </ul>
        ${renderBlankState(context)}
        ${context.overlay ? renderOverlay(context) : nothing}
        ${context.railFlyouts ? renderFlyouts(context) : nothing}
        ${renderPin(context)}
        ${renderPhoneStandIn(context)}
      </nav>
    `;
  }
  const listClasses = joinClasses(
    'sf-menu',
    context.flyouts ? 'sf-menu--horizontal' : '',
    `sf-menu--${presentation(context.appearance)}`,
    // The row's current section: a line on the header's edge (default) or,
    // with indicator fill, the C23 plate (C30).
    context.flyouts && context.indicator === 'fill' ? 'sf-menu--indicator-fill' : '',
    // A column with a border of its own: the path's line lies on it (R072 e).
    !context.flyouts && context.bordered ? 'sf-menu--bordered' : '',
  );
  return html`
    <nav class=${joinClasses('sf-smart-menu', context.collapsed ? 'sf-smart-menu--collapsed' : '', context.search ? 'sf-smart-menu--search' : '', context.rootClass)}
         style=${context.rootStyle || nothing}
         aria-label=${context.label || nothing}
         data-orientation=${context.flyouts ? 'horizontal' : 'vertical'}
         data-overflow=${context.moreItem ? 'more' : nothing}
         data-sf-menu-adapts=${context.adapts.join(' ') || nothing}
         data-sf-menu-owned>
      ${context.collapsed ? renderPanelToggle(context) : nothing}
      ${context.search ? renderSearch(context) : nothing}
      <ul class=${listClasses} id=${`${context.id}--list`} ?hidden=${(context.collapsed && !context.panelOpen) || context.searchEmpty}>
        ${context.drill && !context.flyouts ? renderColumnRows(context, context.items) : renderItems(context, context.items, 1)}${context.moreItem ? renderItem(context, context.moreItem, 1) : nothing}
      </ul>
      ${context.search && context.searchEmpty ? html`<p class="sf-smart-menu-search-empty">${context.searchEmptyWords}</p>` : nothing}
      ${(context.collapsed && !context.panelOpen) ? nothing : renderBlankState(context)}
      ${context.flyouts ? nothing : renderPin(context)}
      ${context.flyouts || context.collapsed ? nothing : renderTabletStandIn(context)}
      ${context.collapsed ? nothing : renderPhoneStandIn(context)}
    </nav>
  `;
}
