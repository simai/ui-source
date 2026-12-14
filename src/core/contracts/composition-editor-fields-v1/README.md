# Composition Editor Fields 1.0.1: нормативный комплект

Комплект публикует типы полей визуального редактора и новые manifests полей.
`simai.composition.editor-manifest.v1`, Recipe 1.0.1, Document v1 и type
manifest v1 не меняются. Реестр типов полей —
`composition-editor-field-kinds.v1.json` (схема записи
`composition-editor-field-kind.v1.schema.json`). Владелец — ui-source.

1.0.1: поля `content.heading` те же; manifest полей следует за типом
`content.heading@1.1.0` (inline-атомы), поэтому в fixture и lock его
`type_version` — 1.1.0.

1.1.0 (2026-11-03, one block editor): the `layout.columns` editor manifest
follows its type to `layout.columns@1.1.0`. The `columns` field is unchanged;
a new `gap` field (`integer@1`, 0..8, default 4) is added. Both parameters take
a value per screen in the Document and print SIMAI Framework grid utilities
(`grid-col-*`, `gap-*`, `md:`/`lg:` prefixes); a 1.0.0 Document (one integer
for every screen, no gap) stays valid and draws the same number of columns.
The `layout.section` editor manifest follows its type to `layout.section@1.1.0`:
the `surface` field is unchanged, and the fields of its parameter sets
(background, spacing, width, grid, alignment, breakout, visibility) follow it.
The toggles need `boolean@1` registered by the host, as `layout.region`'s
`sticky` already did.

1.2.0 (2026-11-04, visual parity): the `layout.section` editor manifest
follows its type to `layout.section@1.2.0`. No field is added or removed; the
`width` field defaults to `normal` and `padding_y` to `8`, the values the
section prints when a Document leaves them unset (the type's
`parameter_defaults`). A Document that sets them keeps its own values.

1.3.0 (2026-11-04, the ui-editor host): the `layout.section` editor manifest
follows its type to `layout.section@1.3.0`. No field is added or removed; the
`background` field offers `accent` as well (background parameter set 1.1.0:
the primary role's fill with on-primary text), the value the section's accent
variant now sets.

1.4.2 (2026-11-16, owner decision C212 (4)): the `layout.section` editor
manifest follows its type to `layout.section@1.4.0`. No field is added or
removed and no default changes; the type now prints its content part as a
flex column one gap apart (`flex flex-col gap-y-3`, a Document's own gap as
`gap-*`) instead of the retired `space-y-*`.

1.5.0 (2026-12-11, the block standard F5, core.runtime 1.84.0): the editor
manifest takes two optional, additive keys. A field may say `quick: true`: it
is one of the 3 to 5 main fields the frame's gear opens. A manifest may list
`converts_to`: the blocks it turns into, each with its field map, its losses
and `content_lost`. The four locked manifests mark their quick fields
(`layout.section`: background, width, padding_y; `layout.columns`:
columns, gap; `content.heading`: level, align, hidden; `layout.region`:
placement, label, sticky). The `content.heading` manifest adds its in-place
`content` field last (`text@1`, inline rich, Enter splits: the data it
already held) and its conversions into the paragraph, quote, list, alert and
code. No other field changes; a manifest without the new keys is read as
before. The field kinds are unchanged.

1.6.0 (2026-12-11, the ui-editor 1.12.0 usability pass, core.runtime 1.88.0):
a field's `property` takes one optional, additive key, `format`, with one
value, `media`: the field holds an address the host may fill from its own
media (an upload giving a `media:<id>` reference). The Framework's
`content.figure` and `content.media` `src` and `content.file` `href` declare
it; their types' data schemas are unchanged, so a stored Document with a plain
address stays valid and draws as before. The field kind is still read from
`type` and `version` alone. The four locked manifests and the field kinds are
unchanged; a field without `format` is read as before.

Also in 1.6.0: a field takes one more optional, additive key, `each`, with one
value, `column`. Its value is an array with one entry per column of the
block's table field (a `table@1` field edited in place), each entry of the
field's kind; only a choice or an integer may say it. It is edited with the
table: it has no server fallback control and is not submitted by a form
(`field_submission_unsupported`). The `content.table` manifest (type 1.3.0)
adds `align` (choice `start`, `center`, `end`) and `widths` (integer 1..100)
per column, props the type already held; not quick. A field without `each`
is read as before.

Only a choice or an integer field may say `each`: a field edited in place
(the table's own `rows`, a text run, a list), a text or a toggle is refused by
its kind in both checks (`editor_each_kind` in validateEditorManifest,
`field_each_kind` in validateFieldKinds), and the block's table field must
stand beside it, never be it (`editor_each_no_table`).

Compatibility rule (1.6.0): a value per column stored as one value, as an
editor that does not know `each` writes it (ui-editor 792e764: `align:
"center"`, `widths: 40`), is accepted and never refused. It means that value
for every column: read (validate, normalize, render, projectEditorFields), it
is the array of that value, one entry per column of the longest row (at most
50). validate does not rewrite the stored Document; normalize returns the
array. How many entries an array holds stays the Document's rule: `widths`
one per column (`table_widths_count`), `align` up to one per column, a
missing column being `start` (an older partial `align` opens as it was). The
field value check accepts one value or 0 to 50 entries, each of its kind.

1.7.0 (2026-12-13, in-place actions, core.runtime 1.96.0; 1.6.0 is the
integration/gb33 edition, which this one follows): a fifth field kind,
`multiline@1`, for text of several lines in a settings panel. Its property
identity is `multiline@1` (not `text@1`, the text edited in place on the
block, and not `string@2`, the one-line `text` kind, which refuses a line
break). It takes `min_length`, `max_length` (required, at most 20000) and
`rows` (2..12, default 4); a submitted CRLF or CR is stored as LF, the tab is
kept, every other control character is refused; the fallback is a
`<textarea dir="auto">` with `rows` and `maxlength`. The `form.textarea`
manifest joins the lock: its `placeholder` field moves from `text` to
`multiline` (the stored value a string, as before), its other fields
unchanged. The other locked manifests are unchanged. A host that registers its property
types and not `multiline@1` gets `editor_property_registration_unknown`, as
for any identity it does not register.

## Файлы

- README.md — этот текст, нормативный.
- fixtures/field-kinds.json — разбор отправленных значений, применение к узлу,
  проверки manifests и серверные fallback-разметки с точными результатами.
- checks/schemas.py — независимая проверка Draft 2020-12.
- checks/normalization-parity.php — независимое PHP-чтение правил: те же
  результаты и те же канонические байты узла.
- contract.lock.json — отпечатки нормативных файлов и manifests.

## Как определяется тип поля

Тип поля выводится из точной идентичности Property поля и наличия `choices`;
новых полей в editor manifest нет. Сопоставление должно быть однозначным,
иначе `field_kind_unknown`.

| Тип | Property | choices | Статус |
|---|---|---|---|
| `choice@1` | string@1 или string@2 | обязательны | формализует существующее |
| `integer@1` | integer@1 | запрещены | формализует существующее |
| `text@1` | string@2 | запрещены | новый |
| `toggle@1` | boolean@1 | запрещены | новый |

Новые типы добавлены только под реальные универсальные сценарии с видимым
результатом renderer: `text` — доступное название области (`aria-label` у
landmark), `toggle` — закрепление области при прокрутке (`sticky`).

## Правила типов

| | choice | integer | text | toggle |
|---|---|---|---|---|
| value schema | строка из choices | safe integer | строка 1..2000 code points | boolean |
| default | обязан быть choice | обязан пройти ограничения | обязан пройти ограничения | false или отсутствует |
| ограничения | min_length, max_length | min, max (обязательны) | min_length, max_length (max обязателен) | нет |
| форма → значение | точная строка | `^-?(0\|[1-9][0-9]*)$` | точная строка без trim и без Unicode-нормализации | `true` → true, отсутствие → false |
| пусто/нет значения | ключ удаляется | ключ удаляется | ключ удаляется | ключ удаляется |
| хранение | строка | число | строка | только true; false удаляет ключ |

Проверка `text`: корректный Unicode (`field_value_unicode`), без управляющих
символов U+0000–U+001F и U+007F, включая перевод строки (`field_value_control`),
длина в code points (`field_value_length`). Атрибут `maxlength` в fallback —
подсказка браузеру (он считает UTF-16), сервер проверяет code points. Остальные
коды: `field_value_choice`, `field_value_type`, `field_value_range`,
`field_submission_invalid` (toggle принимает только `true`).

Проверка manifest по типам — `validateFieldKinds`, в дополнение к
`validateEditorManifest`: `field_kind_unknown`, `field_constraint_unknown`,
`field_constraint_required`, `field_constraint_invalid` (min больше max),
`field_choice_invalid` (вариант нарушает min_length/max_length), `field_default_invalid`. Она не встроена в
`validateEditorManifest`, поэтому manifests продуктов с другими Property не
ломаются.

API: `resolveFieldKind`, `validateFieldValue`, `parseFieldSubmission(field,
raw)` (raw — строка или null), `applyFieldValue(node, field, result)` — новый
узел; исходный не меняется; результат с ошибкой — TypeError. Ключ `props.<target>` удаляется при unset, пустая
плоскость удаляется целиком. Итоговый узел нормализуется Document v1, поэтому
digest одинаков в JS и PHP.

## Новые manifests полей

`layout.region@1.0.0`, все поля — план `props`, владелец `simai/framework`,
подсказка прав `composition.node.update`:

- `placement` — choice string@2 (block, start, center, end), default block,
  basic, visible;
- `label` — text string@2, 1..120, basic, visible;
- `landmark` — choice string@2 (семь landmark), без default, advanced, collapsed;
- `sticky` — toggle boolean@1, default false, advanced, collapsed.

Имя области (`name`) намеренно не редактируется: это структурная идентичность,
по которой продукт связывает области со своими источниками.

## Доступность, темы, локализация

Имя поля — `label_key`, описание — `help_key` через `aria-describedby`.
Роли: choice — combobox (`select`), integer — spinbutton, text — textbox с
`dir="auto"`, toggle — switch (`input type=checkbox role=switch`). Клавиатура —
нативная. Поля `collapsed` выводятся внутри `<details>` с summary-названием;
`hidden` не выводятся и при сохранении пропускаются, их значения не меняются.
Цвета — токены `--sf-surface-1`, `--sf-on-surface`, `--sf-outline`,
`--sf-primary` в `@layer sf.components`, темы light и dark, видимый
`:focus-visible`, цель — WCAG 2.2 AA. Тексты — только через ключи
локализации продукта; подпись варианта — ключ `<label_key>.<choice>` для
стабильных значений. Нет перевода — выводится сам ключ или значение.

## Серверный fallback

`renderFieldFallback(projectedField, {instance, messages})` выдаёт разметку без
JavaScript: `<div class="sf-editor-field" data-sf-field-kind data-sf-field-group>`
с нативным контролом, `label for`, `name="<instance>.<plane>.<target>"` и
`<small class="sf-editor-field-help">`. Экранирование значений атрибутов и текста: `&` → `&amp;`, `<` → `&lt;`,
`>` → `&gt;`, `"` → `&quot;`, `'` → `&#39;`; других замен нет. Продукт может
заменить контрол на `sf-dropdown`, `sf-input` или `sf-switch`, сохраняя имя,
описание и нормализацию. Отправка разбирается `parseFieldSubmission`.

## Совместимость и откат

Прежние три поля и их Property не меняются; они лишь получают формальный тип.
Продукт, которому нужен новый тип, регистрирует его Property (string@2,
boolean@1) — без новой грамматики. Откат — возврат к предыдущей паре Core/Smart:
manifest `layout.region` исчезает вместе с типом, прежние поля не затрагиваются.
