# Smart Dropdown

Smart/runtime wrapper for base `dropdown`.

Tag:

- `sf-dropdown`

Loading model:

- detected by `tags: ['sf-dropdown']` in `src/smart/dropdown/rule.js`
- loaded as smart bundle `cl-dropdown`
- base styles and behavior are loaded through relations with:
  - `dropdown`
  - `inputs`
  - `icon-buttons`

Current scope:

- child-based options via direct `sf-list-item`
- modes:
  - `select`
  - `tag`
- single and multiple selection

Visible option text is separate from its machine `value`. Search matches the
visible label; zero or one match does not disable the control. With `name`, only
the selected machine value(s) are submitted, not presentation/search inputs.
Multiple values retain the existing comma-separated format.

Multiple text mode displays all selected labels, separated by commas. Selected
tags and the accessible summary follow the submitted value order. Avatar options
use their visible avatarTitle (with text/value fallback), including selected tags
and event labels. Text/checkbox options do not invent a decorative tag icon.
Decorative option glyphs are hidden from assistive technology. This presentation
normalization does not reorder the existing serialized values or change events.

The open list has the context menu's geometry (owner C05-C07, docs review
R029): rows as tall as a control of their size, their highlight
`--sf-space-1/4` from the panel's edge and their picture or text
`--sf-space-1/2` inside it; the search is the panel's header (a search icon over
the rows' icons, no frame, a hairline under it; when the rows have no pictures,
the search text stands over the rows' text and the icon at the header's end) and stays put while the rows
scroll; a scrollbar only when the rows do not fit, standing in the inline-end
inset. The base component's documentation has the classes.

The field stands on the whole field ladder, as sf-input does (since 1.18.0): `size` is `1/3`, `1/2`, `1`, `2` or `3`, and the field is as tall as sf-input, sf-button and sf-button-icon of the size (28 / 32 / 40 / 48 / 56 on a desktop), its value on the size's text, its label, help and message a step below, its chevron the size's leading picture, the open list's rows a control of the size. Before 1.18.0 `1/3` and `3` drew as `1/2` and `2` with a console note.
Tag fields grow with wrapped selections, including unbroken long labels. The
toggle has its own place in the row and does not cover the tags; tag-removal
buttons do not shrink with their label. Option labels also wrap inside the
listbox. The same base CSS provides these rules to Smart Dropdown.

While its list is open the dropdown says so on the root
(`document.documentElement.dataset.sfPopoverOpen`, the shared mark sf-popover
raises), so a drawer, a modal or a record panel leaves that Escape alone: they
listen on the document in capture, and without the mark one press closed the
list and the window behind it together. A `multiple` dropdown draws a box
at the end of every option, after its name and any picture, because a class and
`aria-selected` tell a sighted person nothing about what they have picked. A
search that finds nothing says «Ничего не найдено». `list-width="list"` opens
the list at the list's step from a narrow button; the default `field`
keeps it at least as wide as the field.

The actual toggle button is the primary Tab stop. It controls a named listbox;
the optional searchbox is separate from its options. ArrowDown opens search
(or the first available option); ArrowUp opens the last available option.
Arrow keys, Home/End, PageDown/PageUp (by what the list shows) and typed
letters (type-ahead: a prefix typed within half a second, the same letter again
for the next match) move option focus without changing selection; the focused
option is brought into view at once, as far as it needs. Enter or
Space selects; Escape closes without changing selection and restores the
button. Tab closes and continues native page traversal. Home/End in search
remain native editing keys. Independent tag-removal buttons remain reachable.

The shared base/Smart interaction adapter derives missing accessible names
from the visible label, preserves explicit author names/references, and
describes selected values to the toggle. Joined-field and option focus is
keyboard-visible, with an inset ring and a forced-colors outline. Global base
outside-click handling asks Smart to close through its own state method;
it does not edit Smart-rendered DOM.

An explicit empty `value`, including `element.value = {value: ''}`, clears the
previous selection rather than restoring a cached value. Disabling an open
dropdown closes it and preserves selection; disabled user selection/removal
is ignored. Re-enabling restores interaction. This does not prevent an author
from setting a new value attribute programmatically.

Native form reset restores the selection captured at the first connection,
including initial `value` or selected child options. Current reflected `value`
does not replace that default. Labels, tags, selected/ARIA state and form payload
are synchronized without input/change events. Cancelled reset is ignored;
disabled and unnamed controls still reset. The reset subscription follows the
native form owner, is released on disconnect and restored on reconnect. No new
reset attribute or separate public value format is introduced.

Checkbox options (`sf-list-item type="checkbox"`) use the checkbox as a
decorative selection indicator, not an independently focusable/form control.
Set the initial selection with dropdown `value` or option `selected`, not a
separate `checked` state. The shared interaction adapter synchronizes native
checked state and its glyph silently through Checkbox's state API. Clicking
the graphic selects the option once; reset does not synthesize child events.
A disabled option does not change the enabled field's appearance. Popup search
hover does not style the field. Repeated synchronization does not rewrite
unchanged glyph/ARIA DOM, avoiding subtree-observer feedback.

The template consumes the standard rootClass/rootStyle context. Component
classes and CSS-variable settings can be supplied through root-class and
root-style; root-style overrides the captured full style attribute. Dynamic
updates can replace the full root-style string, use setRootStyle(), or edit
individual author declarations with style.setProperty()/removeProperty().
The base class keeps a stable author CSSStyleDeclaration separate from the
boxless host; sequential CSSOM changes no longer erase earlier declarations.
Field/tags/compact buttons use the UI radius role; the popup panel uses the
surface default radius. Existing individual corner and border-side variables
remain explicit overrides. Dropdown field defaults use var() fallbacks so an
inherited --sf-dropdown--radius is not shadowed by a child default declaration.

Positioning uses the shared `SF.Position` contract (Floating UI) and is on by
default; `portal="false"` keeps the in-flow list, which opens below the field
with the positioned list's height: the larger room the screen gives above or
below the field, and its rows scroll beyond it. With Popover API support,
portal panels use the native manual top layer. DOM
ancestry, inherited theme/tokens and Lit-owned nodes remain intact. Without that
API, the same panel is projected into a temporary context containing its
Framework modifiers, resolved SF variables and inherited typography/direction.
The source panel reference remains stable across Lit renders; option and outside
click handlers recognize this owned projection without accepting unrelated nodes.
Ancestor class/style/direction changes refresh the context while it is open.
The fallback context is appended to the closest native modal dialog or
aria-modal dialog boundary, otherwise to body. This keeps it outside clipped
content without placing it behind the modal overlay or in the inert page.
Shared placement measures semantic spacing and clamps to the visual viewport.
Closing restores original DOM position and owned styles/priorities, removes the
temporary context and releases observers. The fallback uses the existing z-index
token scale instead of a hardcoded9999. A hidden/inert ancestor or hidden field
visibility dismisses the panel through its owner, keeping rendered and public
open state consistent. Restoring the ancestor does not reopen the list or emit
a selection event. Historical-engine compatibility remains separate from
feature-disabled Chromium runtime tests.

The portal parameter can change while the list is open. Projection changes
preserve the same search input and its focus; disabling projection restores the
normal DOM position. Base Dropdown watches both portal and data-portal and binds
projected-list pointer handlers only while they are needed. Each selection still
emits one change event, including after repeated mode switches.

## The chevron

The chevron is the field's indicator (owner decision C123, 1.10.0): a glyph
without a plate, the size of the field's leading picture (24 / 20 / 28 at 1,
1/2, 2), quiet at rest and the text's ink while the field is under the pointer.
The whole field opens the list. The chevron stays the button that holds the
focus and `aria-expanded`, the field's one Tab stop; the field draws its ring.

## Inherited value

`inherited-value` is the option value (values joined by commas when several may
be chosen) the field falls back to while nothing is chosen. The field shows the
options' labels as its placeholder, in the placeholder's ink, with a
«наследуется» marker before the chevron -- never as a choice -- and the form
value stays empty. Once something is chosen, the marker gives way to a reset
button in the same place; the chevron keeps its axis. Select mode; a tag-mode
field does not draw it.

The reset is the field's own action (owner decision C123), as a clear is: a glyph without a plate in any state, in the hint's ink at rest and the text's ink under the pointer, the size of the field's text line, with an invisible hit area never under 24 px; the keyboard ring goes round the glyph.

```html
<sf-dropdown name="font" label="Font" inherited-value="inter">
  <sf-list-item value="inter" text="Inter"></sf-list-item>
  <sf-list-item value="georgia" text="Georgia"></sf-list-item>
</sf-dropdown>
```

The reset is a native button named by `reset-label` («Сбросить к наследуемому»,
"Reset to inherited"); the marker's words are `inherited-text` («наследуется»,
"inherited"). Both follow the page's language when unset. Pressing the reset
fires `sf-field-reset` on the host -- bubbling, composed and **cancellable** --
before anything changes:

```js
field.addEventListener('sf-field-reset', (event) => {
  const {value, inheritedValue, name} = event.detail; // value: the own value being dropped
  if (!confirm(`Return ${name} to ${inheritedValue}?`)) event.preventDefault();
});
```

Not prevented, the field empties, says so with its ordinary `change` (detail `value: ''`, `values: []`), shows the
inherited value again and takes focus back on the control. `element.resetToInherited()`
does the same from code and returns whether it reset. While inherited, the
control carries the value as `aria-description` («Наследуется: …»); the visible
marker is hidden from assistive technology so it is not read twice. A browser
reads `aria-describedby` instead of `aria-description`, so when a hint, an error
or a description also describes the control, the same sentence is a hidden note
in the element (`[data-sf-inherited-note]`) that `aria-describedby` names after
them.

The state is shared by sf-input, sf-textarea, sf-dropdown, sf-color and
sf-switch (`src/smart/helpers/inherited-value.js`), so a field reads and resets
the same way whichever control it is. The marker and the reset are one step
down the size ladder and sit inside the field's box with the same gap above,
below and after them.

## In a form: required, errors and validity

Since 1.9.0 the host is the form control through ElementInternals, as
`sf-input` is (owner decision C55). It submits `value` under `name`;
`form.elements[name]` is the `sf-dropdown`. The hidden input is still drawn
and holds the value, but carries no name while the host submits. A browser
without ElementInternals submits through the named hidden input, as before.

- `required` is a constraint: an empty field is `value-missing`, so the form
  does not submit. On the attempt the browser focuses the field's trigger and
  the field shows «Выберите вариант» under it («Choose an option»). An
  inherited value does not count as a value.
- `invalid` and `error-message` show the page's error: the error outline (on
  `appearance="filled"` the error fill) and the message under the field, in
  sf-input's field-message type, at the field's own gap. No error icon is
  drawn, as sf-input draws none.
- `setError({message})` (the action `set-error`) writes both and sets a
  custom error the form will not submit over; an empty message clears them.
  It answers `{outcome: 'applied'}`. Since 1.26.0 `openDropdown()`,
  `closeDropdown()` and `toggleDropdown()` answer an outcome too, as every
  action does: `applied`, or `refused` with the reason `inactive` (a disabled
  control) or `unchanged` (the list already is as asked). They returned the
  element before.
- A person's choice that leaves a value clears the shown error, the page's
  included. Form reset clears the required error.
- The trigger carries `aria-invalid="true"` and names the message in
  `aria-describedby` and `aria-errormessage`.
- `checkValidity()`, `reportValidity()`, `validity`, `validationMessage` and
  `setCustomValidity()` are the host's.
- The focus ring shows on the field when focus comes from the keyboard and
  also when code moves it there after a pointer press elsewhere (the browser
  going to the first invalid field after a click on submit).

```html
<form>
  <sf-dropdown name="city" label="Город" required>
    <sf-list-item text="Казань" value="kazan"></sf-list-item>
    <sf-list-item text="Москва" value="moscow"></sf-list-item>
  </sf-dropdown>
  <sf-button native-type="submit" text="Отправить"></sf-button>
</form>
<script>
  // A server's answer: the error under the field until the person chooses.
  document.querySelector('sf-dropdown[name="city"]')
    .setError({message: 'Доставка в этот город недоступна'});
</script>
```

## The change event

A selection emits `change` on the host — bubbling and composed, the name to
bind. The former name `sf-dropdown:change` still arrives with the same detail.

The detail answers what was chosen and what is selected now:

```js
field.addEventListener('change', (event) => {
  const {value, label, values, multiple} = event.detail;
  save(multiple ? values : value);
});
```

- `value` — the machine value of the item chosen or cleared, `''` when none;
- `label` — its visible text;
- `values` — every selected value after the change, in submitted order;
- `multiple` — whether several values can be selected;
- `item` — the chosen option's **data**, or `null` when a value was cleared:
  the object the dropdown read from the `sf-list-item` or from the items data
  (`text`, `value`, `type`, `size`, `icon`, `disabled`, `group` and the other
  option fields). It is not the `sf-list-item` element, and its `selected` and
  `checked` are what the option was declared with, not the selection now —
  read `values` for that;
- `root` — the emitting `sf-dropdown`, the live element.

`root` is a **live element, not data**: the detail is not JSON, and
`JSON.stringify(event.detail)` throws on its circular structure. Take the
fields you need — `{value, label, values}` are strings and strings, `item` is
plain data — and log or send those. The same holds for every Smart change detail that names its
emitter: `sf-button-group` sends `component`.

Main attributes:

- `template`
- `size`
- `type`
- `mode`
- `multiple`
- `label`
- `hint` — the help line under the field, as `sf-input`'s; the trigger's
  description; an error message takes its place
- `help` — the explanation behind a «?» after the label
- `required`
- `invalid`
- `error-message`
- `placeholder`
- `search`
- `disabled`
- `aria-label`

Children:

- direct `sf-list-item` children are captured as dropdown options

Example:

```html
<sf-dropdown
  size="1/2"
  appearance="bordered"
  mode="select"
  label="Label"
  placeholder="Placeholder"
>
  <sf-list-item kind="text" size="1/2" text="Value 1"></sf-list-item>
  <sf-list-item kind="text" size="1/2" text="Value 2"></sf-list-item>
  <sf-list-item kind="text" size="1/2" text="Value 3" selected></sf-list-item>
</sf-dropdown>
```

## Label, help, errors and focus (C153)

Since 1.14.0 (owner decision C153) sf-dropdown follows sf-input: `help` draws a «?» (`sf-help-mark`) after the label and its «*», a step below the value, the label row keeping its height, named «Подробнее: <label>». The field
shows its own errors in the page's language -- a failed submit shows every
wrong field and focuses the first, a changed field is checked on leaving, a
shown error goes the moment the value is right -- and the browser's bubble
never shows. See sf-input «Errors the field shows itself». The label is in the text ink, the «*» in the label's
ink; hover draws the border in the text ink and focus a 2 px primary edge
inside the field, with no ring outside it.

## Appearance: bordered (FM-9)

Since 1.18.0 the field look is named `bordered`, as every field's
(`sf-input`, `sf-input-textarea`, `sf-input-lookup`, `sf-input-rich`):
`appearance` is `bordered` (the default) or `filled`. `outlined`, its former
name, draws the same until 2027-01-01: the attribute is rewritten to
`bordered` and the use is noted once in `SF.deprecations` with its dates
(change journal `value-dropdown-appearance-outlined-to-bordered`). The base
component's class markup keeps its modifier `.sf-dropdown--outlined`.

## Appearance: band, a trigger-wide menu and option dots (C313, C314)

Since 1.23.0 `appearance="band"` draws the field as a band across its
place: no frame and no radius, the height of an open list's search header
(48 at size 1, 44 on a phone) with a hairline under it, the quiet grey
plate (`--sf-surface-container-low`, 8 %; since 1.25.1 -- a window's head is
paler than a chip or a tonal button, 12 %, View list register VL-43) darkened
by the state layer under the pointer, and the text and the chevron at the open list's row edge (16, 12 on
a phone). It stays grey while its menu is open and after a choice; a page
tints it through `--sf-dropdown-background-color` (the filter field window
uses a scheme's `-container`: 12 % in the light theme, 24 % in the dark).
`--sf-dropdown-band-edge` lets the band reach past its place by a length --
a phone sheet's inset -- with its text and chevron moving in by as much.

`list-width="trigger"` opens the menu at exactly the field's width, edges
flush with it, in place and when it is moved to the top layer
(`field` keeps the field's width as a minimum, `list` the list step).

An option given as data may carry `dot` -- `primary`, `tertiary`, `info`,
`success`, `warning`, `error` or `neutral`; as an element, the attribute
`dot`. Its row draws sf-dot's 8 px disc before the name; the name stays the
row's text.

```html
<sf-dropdown appearance="band" mode="select" list-width="trigger" value="in"
  options='[{"value":"in","text":"любой из","dot":"neutral"},
            {"value":"not_in","text":"ни один из","dot":"error"},
            {"value":"empty","text":"не задано","dot":"tertiary"}]'></sf-dropdown>
```

## Width by the value (C396)

`width="short | medium | long"` (sf-dropdown 1.24.0) sets how wide the field is by the
value it is made for, in characters of the width ladder: `short` 20 (a date, a
number, a code), `medium` 28 (a name, a phone), `long` 44 (a path, an e-mail,
an address) -- the roles `--sf-field--width-short`, `-medium` and `-long` on
`--sf-measure-20`, `-28` and `-44`. That is 160 / 224 / 352 px at text 16 and
140 / 196 / 308 in compact density and on a phone: the characters stay, the
pixels follow the text. The field is at most that wide and the container's
width below it. Without the setting (the default) the field takes the whole
width of its container, as before. Its root carries `sf-field--width-<name>`,
core's rule, so the width holds before the field's own sheet arrives.

```html
<sf-dropdown label="Город" width="medium"></sf-dropdown>
```
