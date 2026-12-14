# Smart Textarea

`<sf-input-textarea>` is the declarative wrapper for the ordinary Textarea component.
It renders a native `<textarea>` and preserves native multiline editing, value,
validation, form submission and reset.

## Inputs

- `size`: `1/3`, `1/2`, `1`, `2` or `3`.
- `appearance` (legacy name `type`): `bordered`, `filled` or `flush`.
- `label`, `placeholder`, `hint`, `value`, `name` and positive `rows`.
- `autocomplete`, `inputmode`, `minlength`, `maxlength`, `spellcheck` and
  `wrap="soft|hard"` are projected to the native control.
- `required`, `readonly`, `disabled`, `invalid`, legacy `error` and
  `error-message` preserve native ownership and accessible relationships.
- `root-class` and `root-style` customize the component root without replacing
  its contract.
- `mask`, `mask-pattern` and `mask-options` enable the optional Mask adapter.
- `inherited-value`, `inherited-text` and `reset-label`: see «Inherited value».

## Auto-grow

`auto-grow` makes the field follow its text: it starts at `min-rows` (default
1), grows one line at a time and, past `max-rows`, stays at that height and
scrolls inside. With no `max-rows` it grows without a cap; a `max-rows` below
`min-rows` is read as `min-rows`. Deleting text shrinks it back. `rows` is not
used while `auto-grow` is on, and the field is not resizable by hand.

```html
<sf-input-textarea label="Comment" auto-grow min-rows="1" max-rows="6"></sf-input-textarea>
```

Heights stay on the size ladder: one row is exactly as tall as an `sf-input` or
`sf-button` of the same size, and each further row adds the text line height of
that size; the padding is the field's own. The browser does the sizing with CSS
`field-sizing: content` where it has it; elsewhere a script measures the text on
input, on a value set from code (`element.value`, `setState`), on form reset and
when the width changes. An IME composition is measured once, when it ends, and
the page does not scroll while the field is measured.

Enter stays a newline. Sending on Enter is a chat composer's own behaviour and is
not part of the textarea.

## Flush

`appearance="flush"` is the field inside a composite control -- a chat
composer, say -- whose own box draws the border, the fill, the shadow and the
focus:

```html
<form class="composer">
  <sf-input-textarea appearance="flush" auto-grow max-rows="8" aria-label="Message"></sf-input-textarea>
  <sf-button icon="send" text="Send"></sf-button>
</form>
```

```css
.composer:has(:focus-visible) { outline: var(--sf-focus--width) var(--sf-focus--style) var(--sf-focus--color); }
```

The field draws no border, no background, no box shadow, no radius, no inline
padding, no margin, no resize handle and no focus ring of its own, on hover,
press and keyboard focus alike. The composite has to show focus with
`:has(:focus-visible)`, because nothing else does; keep the field named with
`label` or `aria-label`. In forced colours the field keeps the system outline,
which a composite's box shadow would not replace.

Its text stays on the size ladder. The block padding is the bordered field's
padding plus its hairline (`--sf-ui-N--space-y-tightness-default`), so the text
stands where the text of an `sf-input` or `sf-button` of the same size stands,
and one row is exactly their height; each further row adds the size's line
height. Measured on the light theme at 1000px:

| size | one row (control height) | block padding | each further row |
| ---- | ------------------------ | ------------- | ---------------- |
| 1/3  | 28px                     | 5px           | 16px             |
| 1/2  | 32px                     | 6px           | 20px             |
| 1    | 40px                     | 8px           | 24px             |
| 2    | 48px                     | 10px          | 28px             |
| 3    | 56px                     | 9px           | 36px             |

On a touch phone the text of a field is lifted to 16px so iOS does not zoom
in; the lines of a textarea then stand on at least the size-1 line (20px on a
phone), so the lines of a 1/2 field no longer touch. A fixed one-row field
keeps its control height.

With `auto-grow` and `max-rows="8"` a field of size 1 is 40px empty and
208px at eight rows, then scrolls inside. `min-rows`, `max-rows` and the
rest of auto-grow are unchanged.

The default resize policy is vertical. Framework utilities such as `resize-y`
and `resize-none` can be passed through `root-class` when a design has an
explicit reason to change it.

## Inherited value

`inherited-value` is what the field falls back to while it holds nothing of its
own. The empty textarea shows it as its placeholder, in the placeholder's ink,
with a «наследуется» marker in a row under the field, at its end; the form
value stays empty. Once text is typed, the marker gives way to a reset button
in the same place.

```html
<sf-input-textarea name="footer" label="Footer" inherited-value="Команда бренда"></sf-input-textarea>
```

The reset is a native button named by `reset-label` («Сбросить к наследуемому»,
"Reset to inherited"); the marker's words are `inherited-text` («наследуется»,
"inherited"). Both follow the page's language when unset. Pressing the reset
fires `sf-field-reset` on the host -- bubbling, composed and **cancellable** --
before anything changes:

The reset is the field's own action (owner decision C123), as a clear is: a glyph without a plate in any state, in the hint's ink at rest and the text's ink under the pointer, the size of the field's text line, with an invisible hit area never under 24 px; the keyboard ring goes round the glyph.

```js
field.addEventListener('sf-field-reset', (event) => {
  const {value, inheritedValue, name} = event.detail; // value: the own value being dropped
  if (!confirm(`Return ${name} to ${inheritedValue}?`)) event.preventDefault();
});
```

Not prevented, the field empties, says so with its ordinary `input` and `change` (from the native textarea, as typing does), shows the
inherited value again and takes focus back on the control. `element.resetToInherited()`
does the same from code and returns whether it reset. While inherited, the
control carries the value as `aria-description` («Наследуется: …»); the visible
marker is hidden from assistive technology so it is not read twice. A browser
reads `aria-describedby` instead of `aria-description`, so when a hint, an error
or a description also describes the control, the same sentence is a hidden note
in the element (`[data-sf-inherited-note]`) that `aria-describedby` names after
them.

The state is shared by sf-input, sf-input-textarea, sf-dropdown, sf-color and
sf-switch (`src/smart/helpers/inherited-value.js`), so a field reads and resets
the same way whichever control it is. The marker and the reset are one step
down the size ladder and sit inside the field's box with the same gap above,
below and after them.

## Required: the error after a submit attempt

Since 1.8.0 a `required` field left empty shows its error once the form's
check fails (a submit attempt, `checkValidity()`, `reportValidity()`), as
`sf-dropdown` does: the error outline (on `appearance="filled"` the error
fill), «Заполните поле» («Fill in this field») under the field in the field-message type at the field's
gap, and `aria-invalid` / `aria-errormessage` on the control. The browser's
own bubble and its focus on the first invalid field stay as they are. Typing
that fills the field, or `form.reset()`, clears it. The page's `invalid` with
`error-message` wins over it.

## Height, the count and code (C141)

A form field follows its text from 3 to 10 rows and then scrolls inside
(`auto-grow` is on, `min-rows` 3, `max-rows` 10). `rows` given without
`auto-grow` keeps a fixed height; `auto-grow="false"` turns growing off. A
`flush` field -- part of a composite such as a chat composer -- grows only with
`auto-grow`, from 1 row, uncapped, as before. The browser's grip is drawn only
with `resize` on a field of fixed height, and never on a touch screen.

With `maxlength` the field counts its text with the rule `sf-chat-composer`
keeps (`src/smart/helpers/char-count.js`): the count «131 / 160» stands at the
end of the message line from 80 % of the limit (always with `counter`); past
the limit the count and the frame are the error colour and the field is
invalid (too-long, «Не больше 160 знаков»), so the form is not sent. The text
is never cut. A polite line speaks once when a threshold is crossed.

`text="code"` is for a snippet of code or configuration (a counter's script,
robots.txt, JSON): the type system's code font, no spelling check or
autocorrection, and the lines as typed -- no wrapping, the field scrolls
sideways. It is not a code editor (no highlighting or completion).

```html
<sf-input-textarea label="Описание для поисковиков" maxlength="160"
  hint="Поисковики показывают около 160 знаков"></sf-input-textarea>
<sf-input-textarea label="Код счётчика" text="code" rows="4"></sf-input-textarea>
```

## State and lifecycle

`element.value` reads current native text; assignment updates the visible
control. `element.state` reports current value, disabled and invalid state.
`setState()` updates the ordinary owner. Disconnect/re-render destroys and
rebinds field, reset and Mask hooks without duplicate listeners.

Use Smart Textarea for free text that may contain multiple lines. Use Input for
single-line values, and a specialized editor for rich text or code. Keep a
visible accessible label and a repair-oriented error message.

## The page's error from code (set-error)

Since 1.15.0 `setError({message})` (the action `set-error`, standard §17.2)
does from a script what `invalid` with `error-message` does in the markup, and
also sets a custom error, so the form does not submit over it: a server's
answer stays under the field until the page clears it. `setError({message:
''})` clears all three. It answers `{outcome: 'applied'}`, as every action
answers an outcome; it does not return the element. `setError('…')` takes the
message positionally too.

```html
<form>
  <sf-input-textarea name="note" label="Комментарий"></sf-input-textarea>
</form>
<script>
  document.querySelector('sf-input-textarea[name="note"]')
    .setError({message: 'Слишком похоже на спам'});
</script>
```

## Label, help, errors and focus (C153)

Since 1.10.0 (owner decision C153) sf-input-textarea follows sf-input: `help` draws a «?» (`sf-help-mark`) after the label and its «*», a step below the value, the label row keeping its height, named «Подробнее: <label>». The field
shows its own errors in the page's language -- a failed submit shows every
wrong field and focuses the first, a changed field is checked on leaving, a
shown error goes the moment the value is right -- and the browser's bubble
never shows. See sf-input «Errors the field shows itself». The label is in the text ink, the «*» in the label's
ink; hover draws the border in the text ink and focus a 2 px primary edge
inside the field, with no ring outside it.

## Width by the value (C396)

`width="short | medium | long"` (sf-input-textarea 1.14.0) sets how wide the field is by the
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
<sf-input-textarea label="Адрес доставки" width="long"></sf-input-textarea>
```
