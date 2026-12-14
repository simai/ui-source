# Smart Tabs

`sf-tabs` presents one locally available panel at a time. The default template
supports text buttons and `variant="icons"`; icon tabs use each item's label as
their accessible name. Text slots remain the accessible label of text tabs.
Give each tablist an `aria-label`, or reference a visible heading through
`aria-labelledby`.

Tabs have two looks (owner decision C96, sf-tabs 1.3.0): the line -- no
`type`, or `type="underline"` -- and the plate, `type="pills"`.
`type="vertical"` is the menu's column. `type="full"` is retired: it draws the
line with `fit="always"`. The historical `scheme` attribute (`default`,
`outline` or `link`) no longer changes the look; it is not a selector for
arbitrary semantic colors, and custom templates may still read it. `full` and
the `outline`/`link` schemes are noted in `SF.deprecations` until 2027-01-01.
Before 1.3.0 no `type` drew filled primary buttons; that look is gone.

A nested `sf-tabs` in a panel slot keeps its own skin; parent skin selectors do
not reach into the nested header. Horizontal lists scroll locally instead of
squeezing labels into individual characters or widening the page. Default
controls can wrap a label wider than the list. Prefer concise labels.

The built-in text/icon templates have one native tab stop, unique stable
tab/panel IDs and reciprocal `aria-controls` / `aria-labelledby` relationships.
A panel is a tab stop of its own only when it holds nothing focusable (APG).
Horizontal navigation uses Left/Right (mirrored in RTL); `type="vertical"`
uses Up/Down. Home/End go to the endpoints. A disabled tab says
`aria-disabled="true"` and stays focusable: the arrows reach it, a press or a
key selects nothing, and its item `hint` says why in a tooltip. Arrows wrap
and move focus while activating the panel --
unless a panel holds a part that starts later (`data-sf-start`, an assembly's
`start: opened`): then the arrows only move the focus and Enter or Space opens
the tab (manual activation, standard 1.3.8 §7.2.1).
Perpendicular arrows retain browser behavior. Keyboard events in panel content
and nested Tabs do not navigate an outer Tabs instance.

A person's choice (a press, a key, «Ещё») sends `sf-tabs-change` with
`{selected, previous, current, item, items}` -- data only -- after the tabs
and panels show the new selection (`aria-selected`, `hidden`); with `lazy`,
after a panel opened for the first time is drawn. The old name
`sf-tab-change` follows until 2026-12-01 with its old detail (`component`,
`tagName`, `template` added), each use noted in `SF.deprecations` with its
dates. `goTo(index)` (the action `go-to`), `active-index` and `selected` (the
entry's id) select a tab without the event, as a native field does, and
`goTo()` answers `{outcome: 'applied'}` or `{outcome: 'refused', reason}`.
Programmatic selection does not move focus, with one exception (sf-tabs
1.7.3): when an arrow, Home or End selects a tab (automatic activation) and the
page answers that `sf-tabs-change` by selecting another tab in the same task --
`goTo()`, `active-index` or `selected` written inside the listener, before it
returns -- the focus moves to the page's tab, so the focused tab, the selected
tab and the tab stop stay one tab. An answer given later (after `setTimeout`,
an `await` or a request) selects the tab but leaves the focus where the key put
it; a press, «Ещё» and manual activation never hand the focus to the page's
answer. In a scrolling row (`overflow="scroll"`) a mouse wheel that turns
only up and down scrolls the page as always; when the page would not scroll
that way (it is at its end or start, or does not scroll, and no box around the
row scrolls), the wheel moves the row instead: down towards the row's end, up
towards its start (sf-tabs 1.7.4). Inside a frame (a docs example) the wheel always
scrolls the page. The row's own movement to a selected tab
takes `--sf-duration-slow`; a press, a touch or a sideways wheel stops it
where it stands. Rendering style changes preserves tab identity, IDs and selection. If an author selects a disabled item, its panel
selection is preserved, but the first enabled tab is the tablist entry point;
an entirely disabled list has no tab stop. Prefer an enabled initial selection.
Use the Smart host's `goTo()` method for imperative selection, not the ordinary
`SF.Tabs.activate()` helper. The ordinary runtime skips the built-in Smart root
and restricts its queries/clicks to the nearest ordinary Tabs owner.

A panel can be the page's own `<div role="tabpanel">` written inside the host
(or placed there by an assembly, with `data-entry="<id>"` per entry): it is
moved, not copied, into the panel row, and shown or closed by its `hidden`
attribute. A slotted panel (`<p slot="panel-0">`) keeps its slot name on the
panel it becomes. Tab, panel and label ids are the host's path id and a local name
(`<id>--tab-1`), never a counter.

### Tabs a server prints (a Markdown renderer)

A server that emits tabs from text (Docara's Markdown) writes the host with
an `id`, its `items`, a name and one `<div role="tabpanel" data-entry="<item
id>">` per item with the panel's content; every panel but the selected one
carries `hidden`. The example `panels` is that markup, and its first-paint
snapshot `static/default/panels.html` is what the server prints inside the
host so the row and the open panel hold their place before the code arrives:
the drawn row and panel row (`data-sf-static`), then the page's own panels as
held children (`data-sf-held`) that carry their content; the code adopts the
drawing and moves the held panels into it. The render tool prints that markup
from the request's settings and children
(ui-source `docs/developer/first-paint-render.md`):

```json
{"tag": "sf-tabs", "attributes": {"id": "order"}, "settings": {"aria-label": "Заказ", "items": [{"id": "main", "label": "Основное"}, {"id": "history", "label": "История"}]},
 "children": "<div role=\"tabpanel\" data-entry=\"main\">…</div><div role=\"tabpanel\" data-entry=\"history\" hidden>…</div>"}
```

Without the list (a renderer that cannot print `items`), each panel names its
own tab: `<div role="tabpanel" aria-label="Основное">`. A tab with no label of
its own takes its page panel's `aria-label` (1.6.0); the panels follow in
order.

```html
<sf-tabs id="order" aria-label="Заказ">
  <div role="tabpanel" aria-label="Основное"><p>Заказ от 12 ноября.</p></div>
  <div role="tabpanel" aria-label="История" hidden><p>Создан, оплачен.</p></div>
</sf-tabs>
```

Printed this way, with no first paint, the tabs still hold their frame before
the script (1.6.0, from core.css, the one sheet a page links before any
code): the row, one control of the tabs' size high, and the panel row's
padding above and below the open panel (`--sf-tabs-main-container--padding-top`
and `-bottom`, `--sf-space-1`), so the open panel stands where it is drawn and
nothing moves when the code arrives. The row is empty until then. Only the
first open panel is shown. Vertical tabs (`type="vertical"`) hold nothing:
print their first paint.
The ids are fixed by the host's `id`, so a server can write them and every
reference holds:

| part | id | refers to |
|---|---|---|
| host path id | `page-<id>` (the host's `id` with `page-` in front; `\W` runs become `-`) | -- |
| tab `n` (0-based, the item's place) | `page-<id>--tab-<n>` | `aria-controls` = its panel's id |
| tab label | `page-<id>--label-<n>` | the tab's `aria-labelledby` |
| page panel of item `n` | its own `id` if the page gave one, else `page-<id>--panel-<n>` | `aria-labelledby` = `page-<id>--tab-<n>`; `data-sf-tab-panel="<n>"` |

Without an `id` the path is the document order (`sf-tabs-<k>`), which a
server cannot know: give every printed host an `id`, unique in the page.
A panel is linked to its item by `data-entry` (the item's `id`); panels
without it are taken in order. The tablist is named by the host's
`aria-label` (required). The code moves the page's panels into the panel row
(the same nodes, never copied), so the panels' content -- links, code
blocks, parts that start later -- is the server's own markup.

A tab's button carries its attributes in one order on every drawing: what
the tabs write (`id`, `role`, `aria-*`, `tabindex`) first, then the data
attributes its button host forwards (`data-sf-tab-index`), so a printed
snapshot matches the drawn one byte for byte (1.5.3, VO-1).

`root-class`, author `style` and `root-style` apply to the visible root. Use
Framework semantic tokens and utilities rather than fixed sizes or colors.
The shared Tabs skin uses an inset keyboard focus indicator, a semantic gap
between the vertical list and panel, and the same selected foreground/background
pair for text and icon tabs. This does not constitute acceptance of every skin,
size, overflow strategy or arbitrary custom template.

Inset focus uses the foreground role belonging to its control surface, rather
than the translucent external focus halo. Its width follows
`--sf-focus--width` and it stands inside the tab by `--sf-focus--inset`. `--sf-tabs--focus-color` is an optional local override
for a custom surface; use a semantic role and recheck its contrast. Forced-colors
mode retains an inset system outline. The shared base component owns this skin.

Arbitrary custom tab component descriptors render without requiring the Loader.
The owned wrapper remains the single named tab and keyboard-focus target; its
rendered Smart visual is inert and hidden from the accessibility tree. Use a
descriptor only as presentation, not to place a second interactive control in
the tab. External custom templates still own their semantic markup.

Reference pattern: https://www.w3.org/WAI/ARIA/apg/patterns/tabs/

## Pills, and what a two-option switch is

`type="pills"` draws rounded tabs where the selected one is the only filled
tab: a plate of `--sf-primary-container` with its ink, the selected role every
component takes (C16). The others are text on the surface with no fill and no
border, whatever `scheme` says, painted only by the surface state layer of what
the pointer does (4 % on hover, 8 % with keyboard focus, 12 % pressed), in the
light and dark themes and with any theme colour. Until 2026-11-01 the
unselected pills took the `scheme` fill; `scheme="outline"`, once the advice
for this, is no longer needed and gives the same pills.

```html
<sf-tabs type="pills" aria-label="Разделы"></sf-tabs>
```

Tabs are not a switch. For a two-option segmented switch — two choices, no
panels — use the segmented control, `sf-segmented`:

```html
<sf-segmented aria-label="Вид" value="edit"
  items='[{"value":"edit","label":"Редактор"},{"value":"code","label":"Код"}]'></sf-segmented>
```

It is a `radiogroup` with one tab stop, arrows, Home and End, and its track is
the height of an `sf-button` of the same `size`. A pill is that height too
(40 px on a desktop, 36 px on a phone at the default size), so a pill row
lines up with the header's buttons. Tabs are for panels: each tab shows its own
panel, and the switch only reports a value.

## Подчёркнутые вкладки: размеры

Вкладки стоят встык, без пустого промежутка: нажимается вся строка. Поле
вкладки по бокам — поле кнопки того же размера (`--sf-ui-<size>--space-x`:
14, 16 и 20px при `size="1/2"`, `1` и `2`; на телефоне 12, 14 и 18px), у
подписи своего поля нет, поэтому между подписями 28, 32 и 40px. У первой
вкладки нет поля в начале, у последней — в конце: буквы первой вкладки стоят
на краю текста, как заголовок над ними. Если вкладки делят строку поровну
(`fit`), поля остаются у всех. Высота вкладки — высота контрола своего
размера (32, 40, 48px; в плотной области `data-sf-density="compact"` — на
ступень ниже, как у кнопок), и вся она нажимается. Линия 2px на любом
размере, ровно под буквами, и переходит к другой вкладке сразу, без
скольжения. Поле вкладки меняется одной переменной `--sf-tabs-padding-inline`.
Значок вкладки стоит от подписи на отступ значка кнопки того же размера
(`--sf-ui-<size>--text-space-x`: 7, 8 и 10px; в плотной области на ступень
меньше; на телефоне 6, 6 и 8px) — так же в плашках и вертикальных вкладках;
линия по-прежнему только под буквами. Плашки (`type="pills"`) стоят через
`--sf-space-1/4` (4px), как теги. У «Ещё» с ошибками метка стоит в четверти
шага после подписи, стрелка — на отступ значка после метки.

Выбранная вкладка — подпись цветом `--sf-on-surface` и линия цветом темы
(`--sf-primary`, меняется через `--sf-tabs-indicator-color`); остальные
подписи спокойнее — `--sf-on-surface-variant`. Полужирная только подпись
выбранной вкладки, и место под полужирную подпись занято у каждой вкладки
заранее: при выборе соседние вкладки не сдвигаются. Под указателем подпись
только темнеет — серой линии нет.

## Вертикальные вкладки

`type="vertical"` — колонка, как у `sf-menu`: строки через
`--sf-space-1/4` (шаг 44px при `size="1"`), буквы в 16px от края колонки
(`--sf-space-1`), подписи от начала строки,
текущая вкладка залита (`--sf-primary-container-active`), под указателем —
слой состояния поверхности. Когда место вкладок уже ступени `h1` (44rem,
решение C181 (2)) — узкая панель, телефон, — вертикальные вкладки
становятся рядом с линией и «Ещё»; ширина экрана здесь не важна.
`fold="never"` оставляет вертикальный список при любой ширине места — для
хоста, который сам задаёт ширину столбца (столбец разделов карточки записи);
`fold="auto"` (по умолчанию) — складывает, как описано выше.

Место вкладок — блок, в котором стоят вкладки и их содержимое (C96 (5),
C289 (5)). Если панели внутри `sf-tabs`, это сам блок вкладок. Если вкладки —
только столбец, а содержимое рядом рисует хост (столбец разделов карточки
записи), место — первый блок вокруг столбца, который шире него: обёртка
столбца и содержимого. Поэтому столбец разделов во весь экран на 1440 остаётся
столбцом, а на телефоне становится строкой с «Ещё».

## Когда вкладки не помещаются

`overflow="more"` (по умолчанию) убирает не поместившиеся вкладки целиком в
кнопку «Ещё (n)» в конце ряда: она открывает стандартное меню с ними.
Вкладки уходят по порядку, с конца ряда; закреплённые (`pinned`) и выбранная
остаются в ряду. Если закреплённые и выбранная вместе не помещаются рядом с
«Ещё», закреплённая уступает место выбранной и уходит в «Ещё» (с последней
закреплённой). Выбранная вкладка, оставшаяся в ряду одна и всё равно шире
ряда, — единственная, которую можно сократить многоточием; любая другая
вкладка либо целиком в ряду, либо в «Ещё». Обрезанной вкладки, затухания у
края и стрелок прокрутки нет.

Самый узкий ряд (1.5.2): у сокращённой выбранной вкладки перед многоточием
остаются хотя бы две буквы. Если двух букв рядом с «Ещё (n)» не помещается,
кнопка «Ещё» показывает только свой значок квадратом высоты кнопки, как
`shrink="icon"` (C370), и подпись выбранной вкладки решается заново на
освободившемся месте: целиком, если помещается, иначе с «…» и не меньше двух
букв. Только если и рядом со значком двух букв нет места, вкладка с иконкой
показывает одну иконку — целиком, со своими отступами (у вкладки с линией —
отступ с внутренней стороны, у плашки — с обеих), без пустого места под
подпись; «Ещё» тогда снова пишет «Ещё (n)», если иконка рядом с ним
помещается. Вкладка без иконки оставляет две буквы и «…». Подписи остаются в
обеих кнопках для чтения с экрана, а скрытая подпись — значок «Ещё» и одна
иконка вкладки — показывается подсказкой Framework (`sf-tooltip`) при
наведении, фокусе с клавиатуры и долгом нажатии. Выбранная вкладка в «Ещё» не
уходит никогда. Срезанной иконки, пустой полоски, одной буквы или иконки при
пустом месте под подпись в ряду нет.
`overflow="scroll"` прокручивает ряд, как раньше было по умолчанию,
`overflow="wrap"` переносит вкладки на следующие строки. В прокручиваемом ряду
выбранная вкладка после нажатия, клавиши или выбора из кода встаёт в ряд
целиком (sf-tabs 1.7.0): прокручивается только сам ряд, страница не двигается.
То же происходит, когда выбор записала страница — `active-index`, `selected`
или новые `items` вместе с выбором (sf-tabs 1.7.1). Полосы прокрутки у ряда
нет, и места под неё ряд не держит: высота ряда одна и та же, помещаются
вкладки или нет.
Стрелки, Home и End тоже ставят выбранную вкладку в ряд целиком, даже когда
клавиши нажимают быстро, одну за другой (sf-tabs 1.7.3).
Пока ряд сам едет к выбранной вкладке (после End, Home или долгой серии
стрелок он плавно прокручивается за полсекунды, `--sf-duration-slow`), человек
может его перехватить: нажатие на вкладку, касание или колесо вбок
останавливают ряд там, где он стоит. Нажатая вкладка остаётся под указателем,
выбрана и в фокусе, ряд не дёргается ни на кадр; касание и колесо двигают ряд
дальше от этого места, и ряд не уезжает туда, куда ехал (sf-tabs 1.7.4).
Колесо мыши только вверх и вниз прокручивает страницу, как всегда. Когда
страница в эту сторону уже не прокрутится (она в конце, в начале или не
прокручивается вовсе, и ни один блок вокруг ряда не прокручивается), то же
колесо двигает ряд: вниз — к концу ряда, вверх — к началу (sf-tabs 1.7.4).
Внутри фрейма (пример в документации) колесо всегда прокручивает страницу.
Колесо с Ctrl остаётся масштабом браузера.
Фокус выбор из кода не переносит, кроме одного случая (sf-tabs 1.7.3): если
стрелка, Home или End выбрали вкладку, а страница в обработчике
`sf-tabs-change` сразу, в той же задаче, выбрала другую (`goTo()`,
`active-index` или `selected`), фокус переходит на вкладку страницы. Ответ
позже — через `setTimeout`, `await` или запрос — вкладку выбирает, а фокус
оставляет там, куда его поставила клавиша.
Затухание края прокручиваемого ряда (класс `sf-tabs--edge-fade` на элементе)
— новый вид, по умолчанию выключен и ждёт решения владельца; ряд тогда
отмечает скрытые края атрибутом `data-sf-tabs-edge` (`start`, `end`, `both`).
У края, за которым ничего нет, затухания нет — и в rtl, где браузер
останавливает ряд за пиксель до конца (sf-tabs 1.7.3).

## Вкладки в шапке контейнера

Вкладки, которые переключают содержимое окна, карточки или блока, ставятся в
полосу шапки — общую часть ядра `.sf-bar` (решение владельца C447). Полоса
ведёт одну линию во всю ширину контейнера, свою высоту и отступы; вкладки
внутри неё своей линии не рисуют, занимают её высоту, а полоса выбранной
вкладки лежит на линии. Кнопки в конце строки стоят посередине: отступ сверху
и до линии один и тот же, `--sf-bar-gap` (по умолчанию `--sf-space-1/3`).

```html
<div class="sf-bar">
  <sf-tabs size="1/2" aria-label="Устройство" items='[{"id":"desk","label":"Компьютер"},{"id":"phone","label":"Телефон"}]'></sf-tabs>
  <sf-button-icon size="1/2" appearance="ghost" scheme="on-surface" icon="close" aria-label="Закрыть"></sf-button-icon>
</div>
```

В полосе стоят вкладки-переключатели без своих панелей: панели — содержимое
контейнера под полосой. Вид — только линия; плашки и вертикальный столбец в
шапку не ставятся. Вкладки задают высоту полосы, кнопки в конце не выше их.

`fit` делит ряд поровну, когда все вкладки помещаются: `auto` (по умолчанию) —
в узком месте (ряд уже 44rem своей ширины, ступень h1), если вкладок от двух до
четырёх; `always` — всегда; `never` —
никогда. Не поместившиеся вкладки и с `fit` уходят в «Ещё (n)».

## Список вкладок

Атрибут `items` принимает короткую строку — подписи через `|`, флаги после
`::` (`Главная::icon-start=home|Архив::disabled`) — или JSON-массив, тот же,
что свойство `items` и `setItems()`. Подпись, в которой есть `|` или `::`,
пишите только в JSON, без похожих символов на замену:

```html
<sf-tabs aria-label="Разделы"
  items='[{"id":"io","label":"Ввод | вывод"},{"id":"ns","label":"a::b","hint":"Пространство имён"}]'></sf-tabs>
```

## Значок, счётчик, ошибки и подсказка

У вкладки есть `id` (прежнее имя — `key`), а также могут быть `icon`, `count`
(небольшой счётчик после подписи), `errors`, `hint` и `href`.

```js
tabs.items = [
  {id: 'all', label: 'Все', count: 128},
  {id: 'mine', label: 'Мои', count: 7, icon: 'person'},
  {id: 'billing', label: 'Оплата', disabled: true, hint: 'Доступно владельцу'},
];
```

`hint` — короткий текст во всплывающей подсказке вкладки; у выключенной
вкладки — почему она выключена. Подсказку читает экранный диктор как описание
вкладки.

`errors` — число ошибок в панели вкладки. Вкладка показывает его меткой
цвета ошибки на строке подписи (`sf-badge line="text"`: высота — строка
подписи, цифра — размер подписи, одна цифра — кружок), и диктор читает его
вместе с названием: «Доступ, 2 ошибки». Если вкладки с ошибками ушли в «Ещё»,
кнопка «Ещё» показывает сумму их ошибок той же меткой и называется
«Ещё (3), 9 ошибок». Форма после неудачной проверки передаёт ошибки по `id`
вкладок и вызывает действие `go-to-error` — открывается первая по порядку
вкладка с ошибкой, и фокус встаёт на первое неверное поле её панели
(`aria-invalid="true"`, `invalid` или `:invalid`):

```js
tabs.setErrors({profile: 0, access: 2});
tabs.goToError(); // {outcome: 'applied'} или {outcome: 'refused', reason: 'no-errors'}
```

## Вкладки только для телефона или компьютера

Вкладка с `devices: ['phone']` рисуется только на телефоне, с
`devices: ['desktop']` — только на компьютере. Ряд вкладок смотрит на ширину
своего места (`SF.device`): уже 600 пикселей — телефон, шире — компьютер, и
следит за ней, пока стоит на странице. Выбранная вкладка рисуется всегда.

## Ссылки вместо вкладок

Если `href` есть у каждой вкладки, ряд — это навигация, а не вкладки: `<nav>`
со ссылками того же вида, у текущей `aria-current="page"`, без ролей вкладок и
без стрелок. Ссылку можно открыть в новой вкладке браузера (Cmd/Ctrl, средняя
кнопка), нажатие переходит по адресу. Панели у такого ряда не рисуются, если
их не дали. С `variant="icons"` ссылки — кнопки-значки того же размера и вида,
названные подписью пункта.

```js
tabs.items = [
  {id: 'orders', label: 'Заказы', href: '/orders'},
  {id: 'archive', label: 'Архив', href: '/archive'},
];
```

## Ленивые панели, адрес и закреплённый ряд

- `lazy` — панель рисуется, когда её вкладку открыли впервые, и дальше
  остаётся нарисованной.
- `hash` — выбранная вкладка пишется в адрес (`#<id>`): «Назад» возвращает
  прежнюю вкладку, а ссылка на `#<id>` вкладки или элемента внутри её панели
  открывает эту вкладку.
- `sticky` — ряд вкладок остаётся на виду, пока панель прокручивается, ниже
  верха окна на `--sf-tabs-sticky-top` (высота закреплённой шапки).
  Ряд закрашен подложкой, на которой стоят вкладки (ближайшая непрозрачная
  подложка, C16): на странице — цвет страницы, в боковой панели — её цвет,
  в окне — цвет окна. Поэтому в тёмной теме ряд не темнее панели.

```html
<sf-tabs aria-label="Профиль" lazy hash sticky
  items="Профиль|Доступ|Уведомления"></sf-tabs>
```

## Настройка вкладок

С атрибутом `configurable` в конце ряда появляется шестерёнка «Настроить
вкладки». Она открывает меню со списком вкладок: их можно переставлять
(мышью, пальцем или клавиатурой) и показывать или скрывать флажком.
Закреплённые вкладки (`pinned: true`) скрыть нельзя. Изменения применяются
сразу, в подвале меню только «Сбросить».

Компонент выбор не хранит. Он сообщает `sf-tabs-settings-change {order,
hidden, reason}` и `sf-tabs-settings-reset` (в `detail` только данные), а
сохранённое берёт от сайта через свойство `settings` или
`setSettings({order, hidden})`. Ключ, которого уже нет среди вкладок,
пропускается. Вкладка, которой нет в сохранённом порядке, встаёт на своё место
и видна. Скрытая вкладка в «Ещё» не попадает — её возвращают в настройках. Но
если скрытая вкладка активна (открыта по ссылке или из кода), она видна на
своём месте, пока активна.
