# sf-modal

Smart modal component.

The base `modal` Loader rule owns the `icon-buttons` and `close` dependencies
used by its generated close action. Smart Modal and Gallery inherit them. When
loading assets manually, include those component styles as well as Modal styles;
loading just modal.js/modal.css does not supply the close glyph.

Keyboard navigation belongs to the top modal. Where the focus goes when the
window opens is `initial-focus` (decisions C25, C39):

- `auto` (the default): the element inside the window that carries the
  standard `autofocus` attribute, as a native `<dialog>` does (an `sf-button`
  hands it to its inner button); without one, in a question window -- one that
  holds a dangerous answer (an `sf-button` with `status="danger"`) or an
  `sf-confirm` -- only answers count, a red badge in the body does not -- its safe
  answer: the declining answer of the `sf-confirm`, or the page's own answer
  that closes the window (`data-sf-modal-close`, the header's × excluded),
  «Отмена». A stray Enter or Space then only closes the question. Otherwise
  the first field of the content takes it (decision C159 (9)), and a window
  with no field gives it to the panel;
- `safe`: the safe answer whenever the window has one;
- `first`: the first control of the content (the header's × excluded);
- `panel`: the panel.

The panel draws no focus ring of its own; the ring belongs to the controls in
it. From the initially focused panel,
Tab enters its first available control and Shift+Tab enters its last. Hidden,
disabled, inert and negative-tabindex controls are not tab boundaries. A panel
with no available controls retains focus on itself. These rules are shared with
ordinary Modal; `display="inline"` keeps normal document navigation.

Native named radio groups contribute their checked eligible input as one Tab
boundary. Groups are scoped by form owner and tree, not name alone. Without an
eligible checked input, entry from the panel chooses the first eligible radio,
reverse entry the last. Unnamed radios remain independent. Read current selection
on each Tab; leave checked/tabindex and native arrow-key behavior untouched.

The visible top modal owns two zero-size focus guards outside its panel. Native
Tab traversal can enter either end of an iframe without inspecting its document,
including opaque sandboxed frames. An iframe exit wraps to an available parent
control. If the wrap destination is another frame, focus returns to the meaningful
dialog panel; the next Tab/Shift+Tab enters the first/last child control natively.
Guards follow shared stack ownership and Smart projection and are removed when
no visible modal remains. Inline regions do not acquire them. Child key events
belong to the child document; keep a parent close action accessible rather than
requiring child scripts or bypassing same-origin policy.

Ordinary and Smart modals share their document's modal ordering and scroll-lock
lifetime for visible dialogs, including Gallery's lightbox. Escape and Tab belong to the top window
even when it is a different type. Closing or removing the top window restores
focus into the remaining one; removing a background window does not steal focus.
Existing per-class registries and instance APIs remain separate. Cancelling
`modal:before-close` leaves that window and the page lock intact.

Since 1.3.0 the modal is a layer of the one document layer stack of the core
(`core/js/layer-stack.js`, standard simai.smart-component 1.3.8 §19), with
`sf-drawer`, the open surfaces (popover, dropdown list, menu, calendar) and the
toast area. The layer opened last is on top and is drawn highest: z-index is
`--sf-z-index-layer` (9000) plus its place times `--sf-z-index-layer-step` (2),
across kinds, so a drawer opened from a modal is above it and a modal opened
from a drawer is above the drawer. Only the top layer handles Escape, a press
on the overlay and Tab; a layer below stands back. The page lock is one lease
for the whole stack. `modal:before-close` (cancelable) and `modal:after-close`
carry `reason`: `close` (the header button), `escape`, `outside` (the
overlay), `cancelled` (a page control with `data-sf-modal-close`) or `api`
(`close()` from a script, or `close({reason})`); the request also carries
`unsaved: false`.

Slot content is the page's: the window places the page's own nodes in its
portal and never copies them, so a listener, a property and the node itself
survive opening and closing (§4.5). The portal carries the element's resolved
`lang` and `dir`, the theme of its nearest `.theme-dark`/`.theme-light`
area, and the variables of the area it stands in: since 1.5.0 every custom
property that resolves differently there than at the end of the body (a
block's `--sf-button-background-color`, a retuned `--sf-primary`, a page's own
`--brand`) is written on the portal, so the window and its content look as
they would where the element is declared. The window's own `--sf-modal-*`
public variables travel by name; its private ones never do, so a window opened
from another does not take the outer panel's sizes. `<sf-modal id="x">` no
longer gives the window's root the same id.

Since 1.1.0 every `modal:*` event bubbles and is composed, as in the base modal
component and `sf-drawer`, so a host can listen on `document`;
`event.detail.modal` names the modal that emitted it. The `on*` helpers and
handlers passed to `SF.create` still receive only their own modal's events. A
listener added with `addEventListener` on an outer modal also hears a nested
one, so check `event.detail.modal`.

The first visible dialog owns the scroll-lock lease until the last visible dialog
leaves, even if the first instance is removed earlier. Pre-existing `overflow-hidden`
classes are preserved independently on html and body. Scrollbar compensation adds
to the computed logical end padding; it does not replace the page's spacing.
Cleanup preserves the original inline value and priority and does not overwrite
padding changed by page code while a dialog was open. With overlay scrollbars or
`preserve-scroll-gap="false"`, Modal does not change the padding declaration.

Calling `open()` while closing cancels the pending close without replacing the
original focus-return target. The interrupted close does not emit
`modal:after-close`; a subsequent completed close emits it once on the component.
The `open` attribute remains until close completes and must not restart the
window while a closing render is being applied.

`open()` enables panel motion by default. `open({animate:false})` (or the compatible
`open(false)` form) disables the panel transition for that accepted opening,
including after an earlier animated opening. Default rendering consumes
`context.animate`; custom templates own their rendering of that choice. The
overlay retains its separate CSS transition. Inline has no panel animation, and
reduced-motion preference disables transitions regardless of this argument.
Inline display neither captures focus on opening nor restores it on closing;
focus outside the inline region remains where the user placed it.

After an accepted close, content immediately becomes inert while the visible
dialog panel retains keyboard focus until the exit transition finishes. Tab stays
on that named panel; actions cannot run again during closing. Background closing
does not steal top-layer focus. Cancelled close leaves content unchanged; reopening
releases only temporary inert attributes, preserving original author inert regions.
The closing guard follows Smart projection and observes new direct panel children
only for the duration of closing. Final close restores focus after hiding content.

Motion uses Framework duration/easing tokens; the close scheduler reads the longest
computed panel/overlay opacity or transform transition (duration plus delay) after
projection, instead of a fixed timer. Reduced motion disables these transitions.
The Close glyph retains system-color mask paint in forced colors, without disabling
native color adjustment on the button or its focus ring.

Focus return checks actual focusability, not just whether the old element still
exists. If the opener is disabled, hidden, inert, detached or rejects focus, use
the remaining visible modal panel. Without a remaining modal, use the nearest
still-available section/article/main/region remembered when opening, then a page
main landmark, then body. Temporary fallback tabindex is removed on blur or removal;
existing or synchronously author-modified tabindex is preserved. A background
modal still never steals focus. No public restore-target option is added.

The default header keeps its title or `header` slot and its actions in normal
flow. Long text wraps, including unbroken words; close and minimize actions keep
their own compact UI-sized targets in both LTR and RTL. The inherited IconButton
UI radius applies to these controls, not the surface radius. Custom content still
owns its internal layout. Ordinary Modal's `headerNodes` replaces the complete
header and does not inject an additional close action.

The header's end buttons, close and minimize, stand at the head's step `1/2`
(owner decision C461, 2026-12-07, amending C205 (2); it was `1/3`): on a desktop
at normal density the button is 32 with a 20 icon, in compact and on a phone 28
with 16. A window with a header bar (`header-class="sf-bar"`, C447) has the same
step, so every window's and drawer's head has one button size. Buttons a page
puts into its own `header` slot take `size="1/2"` too.

The dialog and embedded-document surfaces use the semantic large-surface radius
`--sf-radius--surface`. Do not replace it with a numbered radius token. Projects
may change the semantic token once to adapt all large surfaces; header actions
remain on the separate compact-control radius contract.

## Attributes

- `modal-id`
- `title`
- `text`
- `open`
- `autoload`
- `unclose`
- `hide`
- `hide-modifier`
- `minimized`
- `overlay`
- `show-header`
- `show-close`
- `show-footer`
- `close-on-esc`
- `close-on-overlay`
- `preserve-scroll-gap`
- `position="center|top"`
  - Everything at an edge is `sf-drawer` (owner decision C157 (1), 2026-11-14):
    `inline-start`, `inline-end`, `left`, `right` and `bottom` are its old names
    until 2027-01-01. They still work and are noted in `SF.deprecations.list()`;
    a side window stands at the drawer's step 1 (24rem), a window at the bottom
    is the one sheet (at most 44rem, the grab bar, a swipe down closes it).
    Write `<sf-drawer placement="inline-end">` or `placement="bottom"` instead.
- `mode="inline|ajax|iframe"`
- `display="modal|inline"` — an inline window stands in the page's flow and is
  shown without `open`; `close()` puts it away and `open()` brings it back
- `src` — URL для загрузки или DOM-селектор (`#id`)
- `preload` — предзагрузка контента (по умолчанию `true` для `mode="ajax"`)
- `fullscreen`
- `size` — `question` (28rem), `form` (36rem, the default), `wide` (48rem)
  or `full` (the whole screen); one step narrower in a compact region (26, 32,
  44rem). `auto` is the old name of `form`. A side panel is `sf-drawer`'s
  (decision C159 (1); see «Sizes and the phone»)
- `width`
- `height`
- `blur`
- `blur-type="none|small|medium|large"`
- `overlay-preset="default|focus"`
- `overlay-class`
- `close-class`
- `surface-class`
- `surface-padding`
- `panel-class`
- `header-class`
- `body-class`
- `content-class`
- `footer-class`

## Overlay presets

Use `overlay-preset` for the standard SIMAI Framework modal behavior:

- `default` (the default value) uses the shared black 64 scrim (C20) without blur;
- `focus` uses the same scrim and adds `backdrop-blur-small`.

The scrim is theme-independent. If `backdrop-filter` is unavailable, the
fixed dark scrim remains visible.

`blur` and `blur-type` remain supported for compatibility and explicit
low-level control. They add `backdrop-blur-*` to the same fixed scrim; they do
not replace it. `overlay-class` remains the final extension point.

`blur-*` blurs the element itself. `backdrop-blur-*` blurs content behind the
element, which is the appropriate effect for a modal overlay.

```html
<sf-modal modal-id="settings" overlay-preset="default">
  <div slot="content">Reader settings</div>
</sf-modal>

<sf-modal modal-id="search" overlay-preset="focus">
  <div slot="content">Search</div>
</sf-modal>
```

## Minimize and restore

`hide()` or adding `minimized` keeps the instance open but removes it from the
active modal layers. Its content becomes inert and hidden from accessibility.
If it was the top dialog, focus returns to the remaining visible dialog or its
original page opener. A minimized background dialog does not steal focus.
The page is unlocked when no visible modal remains; open-instance registries
still retain the minimized instance. `show()` or removing `minimized` reactivates
and raises the dialog, then focuses its panel. Provide an external restore action
because controls inside the minimized dialog cannot be used. Inline display
ignores minimization. The existing before-hide/before-show method events remain
cancelable; changing attributes is direct declarative state, not a method event.

The minimize action uses the standard IconButton `icon` variant and its inherited
semantic foreground. Its decorative line uses `currentColor`, not an icon font;
light/dark and native disabled colors follow the base IconButton role rules.

## Inside a box (`data-sf-overlay-container`)

A modal is rendered at the end of `body` and covers the viewport. When it
stands inside an element with `data-sf-overlay-container`, its backdrop and
surface are rendered inside that element and cover it alone (the box gets
`contain: layout`); the page is not scroll-locked. An editor pane or a
documentation example holds its own modal this way without a stage of its
own. The same attribute frames `sf-drawer`.

```html
<div data-sf-overlay-container style="block-size: 24rem">
  <sf-modal open title="Example">…</sf-modal>
</div>
```

## Question window (`size="question"`)

Decision C39: the window of a dangerous question. `size="question"` gives it
the core's question width, `--sf-popup-question-width` (28rem, 26rem in a
compact region; `--sf-modal-question-width` retunes it, `width` still wins),
the window frame (C105: `--sf-space-2`, 20 on a desktop and 16 in compact
density and on a phone, the window's edge counted inside it) and the title every window has (C159 (5): heading step 4 in bold, 20 on 24, 16 on 18 on a phone). The body's small
scroll inset is taken out of the frame, so the title, the content and the
footer start on one line and the × stands on the frame's corner. The title is
`--sf-space-1` above the content; a footer's answers stand at the start,
`--sf-space-3` below it. Below sm (32rem) a question window left at the centre
opens as a bottom sheet: top corners only, no bottom edge, the home-indicator
area kept clear. Its content is `sf-confirm appearance="window"` (the quiet
consequences plate, the name to type, the answers -- see sf-confirm); its
«Отмена» closes the window unless the host cancels `sf-confirm-answer`. Opened
again, the window puts its question again: an `sf-confirm` that took «no» with
no outcome from the host has live answers. Closed without an answer -- by the
×, the backdrop, Escape or the host's `close()` -- the window reports the
decline (`sf-confirm-answer {accepted: false}`) and clears the typed name. An
accepted question is not put again by itself: a host that accepted, closed and
opens the window again sets the question's `state="open"` first (or calls its
`open()`), or the window shows the old answer.

```html
<sf-modal modal-id="menu" heading="Удалить меню «Главное»?" size="question">
  <sf-confirm slot="content" appearance="window" status="danger"
      question="Удалить меню «Главное»?" accept-text="Удалить меню"
      consequence="30 дней меню лежит в корзине — оттуда его можно вернуть.">
    <p slot="description">Меню пропадёт с трёх сайтов: shop, b2b и blog.</p>
    <sf-checkbox slot="options" label="Удалить сразу, без корзины"></sf-checkbox>
  </sf-confirm>
</sf-modal>
```

Every window at the bottom edge (`position="bottom"`) now rounds only its top
corners and draws no bottom edge; one whose frame is its own (no
`surface-padding`) keeps the home-indicator area clear.

A window at the bottom -- a question or a form on a phone -- is the one sheet of
the Framework (decision C157 (5)), drawn as `sf-drawer placement="bottom"` is:
the screen's width up to 44rem, the grab bar 24 × 4 on top, and a swipe down
from it closes the window as × does (a window with changed fields asks first).

## Sizes and the phone

Decision C159 (1, 2): a window is named by what it holds, not measured.
`size="question"` asks one thing, `form` (the default) holds a short form,
`wide` a table or a long form, `full` takes the screen. `width` still wins
for a window that needs its own.

Below sm (32rem) a window at the centre up to `form` is a bottom sheet of
the screen's whole width (top corners only, the home-indicator area kept
clear); a `wide` window and a form of more than three fields take the whole
screen.

The body's edge draws a hairline only while text is under it: over the body
while text is above it, under it while text is below (C159 (3)).

## A window with fields

Decision C159 (6, 7, 9). A window whose content holds a field (an input, a
select, a text area, an `sf-input*`, `sf-dropdown`, `sf-checkbox`,
`sf-switch`, `sf-radio` or `sf-segmented`) is one form:

- the first field takes the focus when the window opens;
- the footer's main answer -- its first answer that is not quiet (`ghost`,
  `link`) and not set apart (`data-apart`) -- submits the content's `<form>`,
  and Enter in a one-line field presses it;
- while the main answer shows `loading` (set it on the `sf-button`), the
  fields are read-only, the window is `aria-busy` and Escape, the × and the
  scrim wait; only `close()` from a script closes it;
- it never closes on its scrim. Escape, the × or «Отмена» after a change ask
  «Закрыть без сохранения?»: «Не сохранять» (danger) first, «Продолжить
  правку» quiet, with the focus. The words are the component's
  (`lang/ru.json`, `lang/en.json`).

One scrim: a window opened over another lays none. At most two windows are
open, and the second is only a question (`size="question"`); `open()` refuses
any other with the reason `stacked` and a console warning.

A window closes in `--sf-duration-fast` on the exit curve, the sheet slides
down; with less motion it is a short fade. Content on its way (`mode="ajax"`)
is a skeleton of three text lines in the window's width.

## Slots

- `header`
- `content` — also whatever is written inside `<sf-modal>` without a slot,
  placed after the slotted content
- `footer`

The slots are read when the window connects and watched after that (1.11.0):
what the page writes into `<sf-modal>` later, open or closed, is what its slot
shows now. A child with `slot="content"`, `"header"` or `"footer"` replaces that
slot's content; a loose child replaces the content. To add to what is shown,
add into a node already placed (a holder, `<div slot="content" id="body">`; a
plain `<div slot>` with no other attribute gives its children and is not kept).

## Long content

A window is never taller than the screen: the header and the footer stay in
view and only the body scrolls. A window drawn in the page
(`display="inline"`) grows with its content. The close button in the header is
`sf-button-close` (decision C14); its button keeps the class
`sf-modal-close-button`.

## Footer actions

Decision C159 (4), every window: the footer starts at the start. The main
answer stands first, then the others, the quiet «Отмена» last; an action of
its own kind (print, delete the record) takes `data-apart` and stands at the
far end. On a phone the answers share the row in halves, the main one first,
and the apart action takes its own row. The gap is `--sf-modal-footer-gap`
(`var(--sf-space-1/3)`: 8, compact 4). The rule is core's
`mix/_mix__window-footer.scss`, shared with `sf-drawer`. Put the actions in
the slot directly, each with `slot="footer"`. The defaults sit under the
utilities, so a utility in `footer-class` still wins (simai/ui-source#26).

A dangerous question (decision C25): the action is a filled danger button,
«Отмена» is quiet and takes the focus when the window opens, so a stray Enter
or Space only closes the window; Escape closes it too.

```html
<sf-modal id="delete-letter" title="Удалить письмо?" size="question">
  <p slot="content">Письмо нельзя будет восстановить.</p>
  <sf-button slot="footer" text="Удалить" status="danger"></sf-button>
  <sf-button slot="footer" text="Отмена" appearance="ghost" scheme="on-surface" autofocus data-sf-modal-close="delete-letter"></sf-button>
</sf-modal>
```

## Methods

- `open()`
- `close()`
- `toggle()`
- `hide()`
- `show()`
- `getModalRoot()`
- `onModalReady(handler)`
- `onModalUpdate(handler)`
- `onBeforeOpen(handler)`
- `onAfterOpen(handler)`
- `onBeforeClose(handler)`
- `onAfterClose(handler)`
- `onBeforeHide(handler)`
- `onAfterHide(handler)`
- `onBeforeShow(handler)`
- `onAfterShow(handler)`
- `setSrc(src)` — динамически загрузить контент из нового источника
- `reloadContent()` — перезагрузить контент из текущего `src`

## Example

```html
<sf-modal id="demo-modal" title="Smart modal">
  <div slot="content">Modal body</div>
  <div slot="footer">
    <button type="button" data-sf-modal-close="demo-modal">Close</button>
  </div>
</sf-modal>
```

### Ajax mode — загрузка по URL

```html
<sf-modal modal-id="ajax-modal" mode="ajax" src="/api/content" title="Loaded via AJAX">
</sf-modal>
```

### Ajax mode — DOM-селектор

```html
<div id="hidden-content" style="display:none;">
  <p>This content will be cloned into the modal.</p>
</div>

<sf-modal modal-id="dom-modal" mode="ajax" src="#hidden-content" title="DOM content">
</sf-modal>
```

### Без предзагрузки

```html
<sf-modal modal-id="lazy-modal" mode="ajax" src="/api/content" preload="false" title="Lazy loaded">
</sf-modal>
```

```js
const modal = document.querySelector('#lazy-modal');
modal.onModalReady(() => {
  modal.reloadContent(); // загружаем контент по запросу
});
```

### Динамическая смена источника

```js
const modal = document.querySelector('#ajax-modal');
modal.setSrc('/api/new-content'); // отменит предыдущую загрузку и загрузит новый контент
```

### Iframe mode

```html
<sf-modal modal-id="iframe-modal" mode="iframe" src="https://example.com" title="External page">
</sf-modal>
```

Iframe загружается автоматически (если `preload` не `false`). Контент отображается в `<iframe>` на всю область модалки.

### Inline mode

```html
<sf-modal modal-id="inline-modal" display="inline" title="Inline content">
  <div slot="content">Этот контент отображается в потоке документа, без overlay и focus trap.</div>
</sf-modal>
```

`display="inline"` — модалка отображается как обычный блок в потоке документа:
- Без overlay
- Без fixed positioning
- Без scroll lock
- Без focus trap
- Esc не закрывает
# SIMAI Framework Modal contract

The machine-readable contract is [`../contract.json`](../contract.json). It is
the source-owned inventory of parameters, states, events, slots/templates,
dependencies, accessibility, theme extension points and frontend/backend call
surfaces.

Frontend:

```js
const modal = document.querySelector("#profile-modal");
modal.onAfterOpen(() => console.info("opened"));
modal.open();
```

Larena backend adapter:

```php
use Larena\Ui\Facades\Smart;

$artifact = Smart::render(
    'ui.modal',
    [
        'modal-id' => 'profile-modal',
        'title' => 'Profile',
        'aria-label' => 'Profile details',
    ],
    $assetActivation,
    $slots,
);
```

`aria-label` is optional when the default visible title is used: the template
links the dialog to its heading through `aria-labelledby`. Custom header or
headerless variants fall back to the `title` value unless an explicit
`aria-label` is supplied.

For Ajax content, `modal:after-content-upload` is the completion signal for
both `success` and `error`. Its `detail.remote` value already contains the
terminal state; aborted requests do not emit completion.
