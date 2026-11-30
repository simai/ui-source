import {html, nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {ref} from 'lit/directives/ref.js';
import {choiceArranges, choiceOptions, fieldOptions, holdsValue, itemValue, matches, optionMoves, optionPhones, optionPins, optionSwatch} from '../settings.js';

// sf-settings' panel look (owner decision C106, 2026-11-12): the settings of a
// list's view -- its fields, their order, the density -- in a panel of its own,
// not in the action menu. The panel is this element's markup and its sheet
// (scss/_smart__settings.scss); the other looks stay sf-menu-context's.
//
//   head     the title, or the groups as tabs; the close button of a popup
//            and of a panel in a page's window that draws none (GB21)
//   search   the setting search: a header over the rows (C06), «from ten rows»
//   body     the groups as sections in one scroll, or the chosen tab's rows;
//            the only part that scrolls (the scroll-area inset rule)
//   footer   apply="instant": one «Сбросить»; apply="button" (a filter):
//            «Применить (N)» then «Сбросить» (FF-5)
//
// A row is a plate (.sf-settings-row) with the control a person works
// (.sf-settings-row-main, the role) and, in a fields list that pins, the pin
// button beside it. A selected row is the theme's light fill with a check in
// one column at the inline end (C106 (2)); a choice of one is the fill alone
// (C106 (3)); the handle stands at the row's start (C106 (6)). The rows of one
// list are one Tab stop with the arrows inside (DP-4); index.js keeps the
// roving tabindex and the keys.

const icon = (name, className) => html`<span class=${className} aria-hidden="true"><i class="sf-icon">${name}</i></span>`;

// An option's colour (GB22): a circle on the outline hairline before its
// name, in the icon's place of the row's line (the sheet sizes it). The
// colour reaches CSS by style.setProperty on the element, never as text in
// a declaration; a row without one among rows with one keeps its place, so
// the names start on one line (C105 H2). It stands on the handle's line in
// the template: no new text node, so the first-paint markup is unchanged.
const SWATCH_PROPERTY = '--sf-settings-row--swatch';
function paint(color) {
    return (element) => {
        if (element) element.style.setProperty(SWATCH_PROPERTY, color);
    };
}
// The row's lead, in one icon slot (GB22, DEV msg-bac72305): the option's
// colour circle, else its icon (an option's icon, a switch's or a range's
// setting icon), else, in a list where another row has one, the slot kept
// empty, so the names start on one line with and without (C105 H2). The
// circle wins over an icon, as in the menu looks.
function lead(row) {
    if (row.swatch) return html`<span class="sf-settings-row-swatch" aria-hidden="true" ${ref(paint(row.swatch))}></span>`;
    if (row.icon) return icon(row.icon, 'sf-settings-row-icon');
    return row.leads ? html`<span class="sf-settings-row-swatch-place" aria-hidden="true"></span>` : nothing;
}

// A setting's icon (an item's icon, as the menu looks draw it before the
// setting's name): a string names a glyph; anything else draws none.
const iconName = (value) => (typeof value === 'string' && value.trim() ? value.trim() : '');

// Whether any row of a list leads with a circle or an icon: then every row
// of it keeps the slot.
const withLeads = (rows) => {
    const leads = rows.some((row) => row.swatch || row.icon);
    return rows.map((row) => ({...row, leads}));
};

// A label over a list (a choice's name, a fields list's): the setting's icon
// in the rows' icon slot, so its text starts where the names under it do.
const labelIcon = (item) => (iconName(item.icon) ? icon(iconName(item.icon), 'sf-settings-panel-label-icon') : nothing);

// What a row shows after its text: the check of a checked row (a fields list,
// C106 (2)), the switch of a switch, nothing for a choice (the fill alone).
function mark(kind, checked) {
    if (kind === 'switch') {
        return html`<sf-switch class="sf-settings-row-switch" size="1/2" ?checked=${checked} inert aria-hidden="true"></sf-switch>`;
    }
    if (kind === 'field') return icon('check', 'sf-settings-row-check');
    return nothing;
}

// One row. `row` is {key, kind: field|switch|option, role, checked, text,
// caption, disabled, hidden, current, setting, option, handle, pin, pinned,
// sorts, pins}. sorts and pins say the list orders or pins; handle and pin
// that this row does. A row that does not (an option with sortable: false or
// pinnable: false, a table's system column) keeps the handle's and the pin's
// places empty, so its text stands where its neighbours' does (C105 H2: a row
// without an icon among rows with icons keeps the icon's place).
function renderRow(row, context) {
    const {words, size} = context;
    const main = html`<span class="sf-settings-row-main" role=${row.role}
            aria-checked=${row.checked ? 'true' : 'false'}
            aria-disabled=${row.disabled ? 'true' : nothing}
            tabindex=${row.current ? '0' : '-1'}
            data-sf-setting=${row.setting}
            data-sf-option=${row.option ?? nothing}>
            ${row.handle ? icon('drag_indicator', 'sf-settings-row-handle') : row.sorts ? icon('drag_indicator', 'sf-settings-row-handle-place') : nothing}${lead(row)}
            <span class="sf-settings-row-text">
                <span class="sf-settings-row-label">${row.text}</span>
                ${row.caption ? html`<span class="sf-settings-row-caption">${row.caption}</span>` : nothing}
            </span>
            ${row.pins ? html`<span class="sf-settings-row-pin-place" aria-hidden="true"></span>` : nothing}
            ${mark(row.kind, row.checked)}
        </span>`;
    // The pin is the Framework's icon button (defect ST-2, owner decision
    // C166; C160 (1)): it shows its name as the Framework tooltip (the short
    // word, its title), and its accessible name says what a press does with
    // the row («Закрепить: Тёги», «Открепить: Тёги»). Its icon is the row's
    // line: the panel's size, height low (1/2: 20 in 28; 1: 24 in 32). One Tab stop with the
    // rows: the arrow inward reaches it (tabindex -1 on its button). Its
    // data-* go down to the native button with the host's other attributes.
    // It is plain (1.13.3, the plain rule of remark R39, decision C458): it
    // has no plate at rest and its hover plate touched the row's own; a
    // pinned row's pin is in --sf-primary (the sheet, on data-pinned).
    const pin = row.pin
        ? html`<sf-button-icon class="sf-settings-row-pin" icon="push_pin" appearance="plain"
                size=${size === '1' ? '1' : '1/2'} height="low"
                tabindex="-1"
                aria-label=${`${row.pinned ? words.unpin : words.pin}: ${row.text}`}
                title=${row.pinned ? words.unpin : words.pin}
                data-sf-setting=${row.setting} data-sf-option=${row.option}></sf-button-icon>`
        : nothing;
    // The «На телефоне» switch of a field (study S-A (2), VL-82: one column
    // list decides the desktop and the phone): the row's own switch, as a
    // switch row draws it -- sf-switch 1/2 for its look, the span the role and
    // the name («Статус: на телефоне»). One Tab stop with the rows: the arrow
    // inward reaches it after the pin. A field that has none (phoneSwitch:
    // false, a table's system column) keeps its place empty.
    const phone = row.phones
        ? (row.phone
            ? html`<span class="sf-settings-row-phone" role="switch" tabindex="-1"
                    aria-checked=${row.onPhone ? 'true' : 'false'}
                    aria-disabled=${row.disabled ? 'true' : nothing}
                    aria-label=${words.phoneOf(row.text)}
                    data-sf-setting=${row.setting} data-sf-option=${row.option}><sf-switch size="1/2"
                    ?checked=${row.onPhone} ?disabled=${row.disabled} inert aria-hidden="true"></sf-switch></span>`
            : html`<span class="sf-settings-row-phone-place" aria-hidden="true"><sf-switch size="1/2" inert></sf-switch></span>`)
        : nothing;
    return html`<div class=${['sf-settings-row', `sf-settings-row--${row.kind}`, row.pins ? 'sf-settings-row--pins' : '', row.phones ? 'sf-settings-row--phones' : ''].filter(Boolean).join(' ')}
            ?hidden=${row.hidden}
            ?data-checked=${row.checked}
            ?data-pinned=${row.pinned}
            ?data-phone=${row.onPhone}
            ?data-disabled=${row.disabled}>${main}${pin}${phone}</div>`;
}

// The rows of one list, and whether each is the list's Tab stop: the one the
// person last stood on (index.js remembers it by its key), else the first one
// shown -- for a choice, the chosen one (a radio group's stop is its checked
// radio).
function withCurrent(rows, remembered) {
    const shown = rows.filter((row) => !row.hidden && !row.disabled);
    const current = shown.find((row) => row.key === remembered)
        ?? (rows[0]?.kind === 'option' ? shown.find((row) => row.checked) : null)
        ?? shown[0];
    return rows.map((row) => ({...row, current: row === current}));
}

function listOf(key, role, label, rows, context, {sortable = false} = {}) {
    const marked = withCurrent(rows, context.current.get(key));
    if (!marked.length) return nothing;
    const empty = marked.every((row) => row.hidden);
    return html`<div class="sf-settings-list" role=${role} aria-label=${label || nothing}
            data-sf-list=${key} ?hidden=${empty}
            aria-description=${sortable ? context.words.moveHint : nothing}>
            ${repeat(marked, (row) => row.key, (row) => renderRow(row, context))}
        </div>`;
}

// The rows a group's settings make, in their lists: the switches standing
// together are one list, a choice is a radio group, a fields list is a list
// of its own; a heading heads the rows under it, a separator is a line.
function renderItems(items, context) {
    const parts = [];
    let switches = [];
    const flush = () => {
        if (!switches.length) return;
        const key = `switches:${switches[0].setting}`;
        parts.push(listOf(key, 'group', '', withLeads(switches), context));
        switches = [];
    };
    for (const item of items) {
        if (item.type === 'heading') {
            flush();
            parts.push(html`<div class="sf-settings-panel-label" role="presentation">${item.text ?? ''}</div>`);
            continue;
        }
        if (item.type === 'separator') {
            flush();
            parts.push(html`<div class="sf-settings-panel-separator" role="separator"></div>`);
            continue;
        }
        if (!holdsValue(item)) continue;
        if (item.type === 'switch') {
            switches.push({key: item.id, kind: 'switch', role: 'switch', setting: item.id, checked: itemValue(item),
                text: item.text ?? '', caption: item.caption, disabled: Boolean(item.disabled), icon: iconName(item.icon),
                hidden: !matches(context.query, item.text, item.caption, item.keywords)});
            continue;
        }
        flush();
        if (item.type === 'choice') {
            const value = itemValue(item);
            const hit = matches(context.query, item.text);
            // A choice that orders (a filter's templates, C106 (3), (6)): the
            // fill alone for the chosen one, the handle at the start, the pin
            // at the end, the pinned on top -- a fields list's row without its
            // check.
            const arranges = choiceArranges(item);
            const options = arranges ? choiceOptions(item) : (Array.isArray(item.options) ? item.options : [])
                .filter((option) => option && option.id !== undefined && option.id !== null);
            const swatches = options.map((option) => optionSwatch(option.swatch));
            const rows = withLeads(options.map((option, at) => ({key: String(option.id), kind: 'option', role: 'radio', setting: item.id, option: String(option.id),
                    checked: option.id === value, text: option.text ?? '', disabled: Boolean(item.disabled || option.disabled),
                    swatch: swatches[at], icon: swatches[at] ? '' : iconName(option.icon),
                    pinned: arranges && Boolean(item.pinnable && option.pinned),
                    sorts: Boolean(item.sortable), pins: Boolean(item.pinnable),
                    handle: optionMoves(item, option), pin: optionPins(item, option),
                    hidden: !hit && !matches(context.query, option.text, option.keywords)})));
            if (item.text) parts.push(html`<div class="sf-settings-panel-label" role="presentation" ?hidden=${rows.every((row) => row.hidden)}>${labelIcon(item)}${item.text}</div>`);
            parts.push(listOf(`choice:${item.id}`, 'radiogroup', item.text, rows, context, {sortable: Boolean(item.sortable)}));
            continue;
        }
        if (item.type === 'fields') {
            const phones = Boolean(item.phoneSwitch);
            const rows = fieldOptions(item).map((option) => ({key: String(option.id), kind: 'field', role: 'checkbox', setting: item.id,
                option: String(option.id), checked: Boolean(option.checked), pinned: Boolean(option.pinned),
                text: option.text ?? '', disabled: Boolean(item.disabled || option.disabled),
                sorts: Boolean(item.sortable), pins: Boolean(item.pinnable),
                handle: optionMoves(item, option), pin: optionPins(item, option),
                phones, phone: optionPhones(item, option), onPhone: phones && Boolean(option.phone),
                hidden: !matches(context.query, option.text, option.keywords)}));
            // A list with phone switches names their column at its end, over
            // the switches («На телефоне»); each switch carries its own name,
            // so the caption is not read out.
            const caption = phones ? html`<span class="sf-settings-panel-label-end" aria-hidden="true">${context.words.phone}</span>` : nothing;
            const label = item.text && context.layout !== 'tabs' ? item.text : '';
            if (label || phones) parts.push(html`<div class=${['sf-settings-panel-label', phones ? 'sf-settings-panel-label--phones' : ''].filter(Boolean).join(' ')} role="presentation" ?hidden=${rows.every((row) => row.hidden)}>${label ? labelIcon(item) : nothing}${label}${caption}</div>`);
            parts.push(listOf(`fields:${item.id}`, 'group', item.text, rows, context, {sortable: Boolean(item.sortable)}));
            continue;
        }
        if (item.type === 'range') {
            parts.push(html`<label class="sf-settings-row sf-settings-row--range" ?hidden=${!matches(context.query, item.text)}>
                ${iconName(item.icon) ? icon(iconName(item.icon), 'sf-settings-row-icon') : nothing}<span class="sf-settings-row-text"><span class="sf-settings-row-label">${item.text ?? ''}</span></span>
                <input class="sf-settings-row-range" type="range" data-sf-setting=${item.id}
                    min=${item.min ?? 0} max=${item.max ?? 100} step=${item.step ?? 1} .value=${String(itemValue(item))}
                    ?disabled=${Boolean(item.disabled)} aria-valuetext=${`${itemValue(item)}${item.unit ?? ''}`}>
                <output class="sf-settings-row-value">${itemValue(item)}${item.unit ?? ''}</output>
            </label>`);
        }
    }
    flush();
    return parts;
}

// A section: its heading over its rows. The untitled group of the settings
// between groups has no heading.
function renderSection(group, context) {
    return html`<section class="sf-settings-panel-section" aria-label=${group.text || nothing}>
        ${group.text ? html`<div class="sf-settings-panel-heading">${group.text}</div>` : nothing}
        ${renderItems(group.items, context)}
    </section>`;
}

function renderHead(context) {
    const {groups, layout, tab, size, words} = context;
    const tabs = layout === 'tabs'
        ? html`<sf-tabs class="sf-settings-panel-tabs" type="underline" size=${size === '1' ? '1' : '1/2'}
                items=${groups.map((group) => group.text || words.label).join('|')}
                active-index=${String(tab)}
                @sf-tabs-change=${(event) => {
                    event.stopPropagation();
                    context.component.chooseGroup(Number(event.detail?.current ?? 0));
                }}></sf-tabs>`
        : html`<span class="sf-settings-panel-title">${context.label}</span>`;
    // A popup's close, and a panel's in a page's window that draws none of
    // its own (GB21, Docara K-13): the same button, named by close-label.
    const close = context.popup || context.shellClose
        ? html`<sf-button-icon class="sf-settings-panel-close" appearance="ghost" scheme="on-surface" size=${buttonSize(context)} icon="close"
                aria-label=${words.close} title=${words.close} data-sf-close data-drawer=${context.sheetClose ? 'close' : nothing}></sf-button-icon>`
        : nothing;
    return html`<div class="sf-settings-panel-head">${tabs}${close}</div>`;
}

function renderSearch(context) {
    if (!context.search) return nothing;
    return html`<label class="sf-settings-panel-search">
        <span class="sf-settings-panel-search-icon" aria-hidden="true"><i class="sf-icon">search</i></span>
        <input type="search" class="sf-settings-panel-search-input" autocomplete="off" spellcheck="false"
            placeholder=${context.words.search} aria-label=${context.words.search} .value=${context.query} data-sf-search>
    </label>`;
}

// The panel's buttons take its size (owner decision C22: no hand size 1/2;
// the density of the region steps them down with the rows).
const buttonSize = (context) => (context.size === '1' ? '1' : '1/2');

// A filter's footer: «Применить (N)» first, then «Сбросить» (owner decision
// C157 (3): the actions at the start, the main one first).
function renderFooter(context) {
    const {words, apply, count} = context;
    const size = buttonSize(context);
    const reset = html`<sf-button size=${size} appearance="outline" scheme="on-surface" text=${words.reset} data-sf-reset></sf-button>`;
    if (apply !== 'button') return html`<div class="sf-settings-panel-footer">${reset}</div>`;
    const label = count ? `${words.apply} (${count})` : words.apply;
    // The main action first (C157 (3), C159 (4), FF-5).
    return html`<div class="sf-settings-panel-footer"><sf-button size=${size} text=${label} data-sf-apply></sf-button>${reset}</div>`;
}

export function renderPanel(context) {
    const {groups, layout, tab, query} = context;
    const shown = layout === 'tabs' ? [groups[tab] ?? groups[0]].filter(Boolean) : groups;
    const body = shown.map((group) => (layout === 'tabs' ? renderItems(group.items, context) : renderSection(group, context)));
    return html`<div class=${['sf-settings-panel', `sf-settings-panel--size-${context.size === '1' ? '1' : '1-2'}`, context.popup ? 'sf-settings-panel--popup' : '', context.rootClass].filter(Boolean).join(' ')}
            role=${context.popup ? 'dialog' : 'group'}
            aria-label=${context.label}
            ?hidden=${context.popup && !context.open}>
        ${renderHead(context)}
        ${renderSearch(context)}
        <div class="sf-settings-panel-body" role=${layout === 'tabs' ? 'tabpanel' : nothing}
            aria-label=${layout === 'tabs' ? (shown[0]?.text || context.label) : nothing}>
            ${body}
            <p class="sf-settings-panel-empty" role="status" ?hidden=${!query || !context.nothingFound}>${context.words.empty}</p>
        </div>
        ${renderFooter(context)}
        <span class="sf-settings-panel-live" aria-live="polite" aria-atomic="true"></span>
    </div>`;
}
