# sf-editor-overlay

Smart Composition overlay — слой редактора поверх отрисованного Composition
Document: рамки при наведении и выборе, панель действий над блоком, одно место
вставки у стыка под указателем, плавный перенос блоков мышью и клавиатурой и
дерево структуры для клавиатуры. HTML холста не меняется, поэтому публичный вывод
и его digest одинаковы с открытым и закрытым редактором.

Код загружается по требованию: загрузчик Framework подключает
`smart/composition-overlay` только на страницах с тегом `sf-editor-overlay`.

## Базовое использование

```html
<sf-editor-overlay id="overlay" for="canvas" accepts="blocks"></sf-editor-overlay>
<div id="canvas"><!-- SF.Composition.render(document).html --></div>
```

```js
await customElements.whenDefined('sf-editor-overlay');
overlay.attach(canvas);
overlay.setDocument(document, {describe: (node) => ({label: titleOf(node), icon: iconOf(node)})});
overlay.setActions([
  {id: 'move', label: 'Перетащить', icon: 'drag_indicator'},
  {id: 'settings', label: 'Настройки', icon: 'settings', priority: 'pin'},
  {id: 'move-up', label: 'Выше', icon: 'arrow_upward', priority: 1},
  {id: 'move-down', label: 'Ниже', icon: 'arrow_downward', priority: 1},
  {id: 'remove', label: 'Удалить', icon: 'delete', tone: 'danger', priority: 2},
  {id: 'copy', label: 'Копировать'},
]);
overlay.setDropFilter((place, item) => place.slot === 'default');
```

После загрузки `SF.CompositionOverlay` даёт `OVERLAY_EVENTS`, `overlayNodes(document)`
и `checkOverlayActions(actions)`.

Если после `setDocument` выбранного узла больше нет, выбор снимается
(`node_id: null`); если фокус был на панели действий, выбирается родитель и
фокус переходит в дерево.

Оверлей ставится перед холстом, внутри той же прокручиваемой области: дерево идёт
первым в порядке Tab, а рамки и панель лежат в прокручиваемом содержимом и едут
вместе с ним, без скрипта на прокрутке (см. «Where the parts live»). Это блок нулевого
размера: в родителе с `gap` (flex, grid) он прибавит один `gap`, поэтому родителем
лучше сделать обычный блок.

## Атрибуты

- `for` — id холста;
- `frame` — id iframe-холста того же origin (рамочный режим, вместо `for`);
- `accepts` — группы `sf-sortable`, элементы которых можно бросить на места вставки;
- `label` — имя дерева структуры;
- `placement` — где стоит панель действий: `top` или `side` (см. «Which placement to choose»);
- `passive` — оверлей не берёт ввод холста (с 1.5.0, см. «Пассивный режим»).

## Методы

`attach(canvas)`, `setDocument(document, {describe})`, `setActions(actions)`,
`setMessages(messages)`, `setDropFilter(filter)`, `setInsertionTarget(target)`,
`select(id)`; в рамочном режиме ещё `attachFrame(iframe)`, `setNodes(nodes, {describe})`,
`edit(id)` и `refresh()` (см. «Framed canvas» ниже).

## Actions

`setActions` takes up to 16 actions `{id, label, icon, shortcut, disabled, tone, priority}`.
Only `id` (`^[a-z][a-z0-9-]{0,63}$`) and `label` are required.

The toolbar (owner decision C170, 1.9.0) starts with the selected block's kind icon
and name, as `describe(node)` gives them (`{label, icon}`, `icon` a Material Symbols
name); the name is cut with an ellipsis before the row would overflow. No label is
drawn above the frame: a block's parameters belong in the host's side panel, opened
by an action such as «Настройки». Then the icon actions stand in groups: neighbours
with the same `priority` are one group, the grip (`drag_indicator`) is a group of its
own; buttons 4 apart, a separator between groups. Up to five icon actions stand in the
row; the rest, and every action without an icon, are under ⋯ «Ещё» at the end, the
standard menu. The host decides which actions are frequent by giving them an icon and
putting them first.

- `icon` is an icon name: the button is `sf-icon-button` at size 1/2 (32 px; 44 on a
  phone), icon only, with `label` as its accessible name and `sf-tooltip` holding the
  label and the shortcut. Without an icon the action is a row of «Ещё»;
- `priority` is the word of the row engine (owner decision C155): when the row has no
  room, whole groups leave for «Ещё», the biggest number first and a group without a
  number before any numbered one; `"pin"` never leaves, nor does the grip;
- `shortcut` is the keys as the tooltip shows them: `⌥↑`, `⌥↓`, `⌘D`, `⌫`, `Enter`.
  While focus is in the tree, on the toolbar or in the frame, the key sends the same
  `sf-composition-overlay-apply` as the button, for the selected node. After a click
  on a canvas bound with `for` (1.5.1) the key works where the click left focus: on
  the canvas, on an element in it that types no text, or on the scroller or body
  around it; a text field or an editable in a block keeps its keys. `⌘` is Command
  or Control and `⌫` is Backspace or Delete. What the action does is the host's;
- `disabled` dims the button where it stands, so its neighbours do not move; its key
  sends nothing;
- `tone: 'danger'` colours the hover only;
- the action whose icon is `drag_indicator` is the grip a block is dragged by. The
  block dims, one line shows where it lands, the canvas scrolls near its edges and
  Escape cancels. A drop sends `sf-composition-overlay-move`, whose `position` is the
  place among the other siblings, without the block itself. A press without a move
  sends nothing; from the keyboard it is an ordinary `apply`. Without a grip a block
  moves from the keyboard (the tree: Space picks it up, arrows choose, Enter drops) or
  by the host's own «Выше» / «Ниже» actions; the frame has no label to drag by
  since 1.9.0.

The toolbar updates its buttons in place, by `id`: another `setActions` loses neither
focus nor a tooltip, so a host may call it on every change.

The selected block is a 2 px line 2 px clear of its content; the hover a 1 px line.
The «+» under the selected block is always shown, a round button above the line; the
seam under the pointer shows its own «+». Below the sm breakpoint (32rem, a phone) the
toolbar is a bar at the bottom of the screen with 44 px buttons and the «+» that adds
after the selected block; there is no grip there. While a block is dragged, its place
is the kit's one 2 px drop line, the same as `sf-sortable`'s.

## Which placement to choose

Choose `top`, the default: the toolbar stands above the block, right-aligned. It
needs no room beside the block, works at any width and never covers the selected
block, only the one above it. So the first block has room too, give the scroller a
top padding of at least the toolbar's height (40 px and the gap); without it the
toolbar of a block that fits stands under the block.

Choose `side` for a host that always has free room beside the block, such as a narrow
paper on a wide canvas: the toolbar never overlaps a neighbouring block but takes a
column. Where the room is missing it stands above the block, as `top` does.

A block too tall to show with its toolbar keeps the toolbar on screen, stuck to the
scroller's edge, while the block is on screen. While the top of such a block shows,
the toolbar stands above it; once the top has gone past the edge it lies over the
block, because no other place on screen is left. A block that fits is never covered,
and its toolbar scrolls away with it.

## Where the parts live

In the same scroller as its canvas, the overlay's frames, toolbar and insertion point
lie in the scrolled content and travel with it: nothing runs on scroll and a frame
never trails its block. A script measures only when geometry changes: the size of the
canvas, its document, the scroller, the selected block or the window, a new node list,
or `refresh()`. The element carries `data-sf-overlay-place="content"`.

Outside that scroller the parts stay fixed to the viewport and follow its scroll by
script, a frame late (`data-sf-overlay-place="viewport"`). The same goes for scrolling
inside the canvas itself: an iframe that scrolls within itself moves its nodes by
script. So make a frame as tall as its letter and scroll the area around it.

## События

- `sf-composition-overlay-select` — `{ids, id}` (словарь 1.1.5, `select`), и
  прежнее `node_id`;
- `sf-composition-overlay-apply` — `{action, scope: 'entry', ids}`: действие
  панели для выбранного узла (словарь, `apply`). Прежнее
  `sf-composition-overlay-action` (`{action_id, node_id}`) приходит следом до
  2026-12-01;
- `sf-composition-overlay-insert` — `{parent, slot, index}` и прежнее
  `parent_id`, из библиотеки ещё `{item, from, mode}`;
- `sf-composition-overlay-move` — `{ids, id, parent, position}` (словарь,
  `move`: одно перемещение) и прежние `node_id`, `parent_id`, `slot`, `index`;
- `sf-composition-overlay-change` — `{id, value, previous}`, только в рамочном
  режиме, отменяемое. Прежнее `sf-composition-overlay-edit`
  (`{node_id, value, previous}`) приходит следом до 2026-12-01; отмена любого
  из двух отменяет оба;
- `sf-editor-overlay-open` (с 1.5.0) — `{ids, id, node, point, trigger}`
  (словарь, `open`): человек просит открыть узел. `trigger`: `click` — второй
  щелчок по уже выбранному узлу, `dblclick` — двойной щелчок по узлу (он же
  выбирает узел), `enter` — Enter на выбранном узле в дереве. `point` — `{x, y}`
  в координатах холста: от левого верхнего угла рамки (border box) элемента
  холста, в рамочном режиме — от угла окна фрейма (клиентские координаты его
  документа); для щелчков это точка указателя, для Enter — центр блока узла;
  `null`, если её не измерить. Одно событие на жест: двойной щелчок по уже
  выбранному узлу шлёт `open` один раз (от первого щелчка). Редактируемый узел
  рамочного холста открывается своей правкой строки и `open` не шлёт. Как и
  другие события, до 2027-01-01 приходит и под прежним тегом:
  `sf-composition-overlay-open`.

  ```js
  overlay.addEventListener('sf-editor-overlay-open', ({detail}) => {
    const box = canvas.getBoundingClientRect();
    openEditorIn(detail.node, detail.point && {x: box.left + detail.point.x, y: box.top + detail.point.y});
  });
  ```

`SF.CompositionOverlay.OVERLAY_EVENTS` — новые имена,
`OVERLAY_EVENTS_LEGACY` — прежние.

События несут только намерение. Хост меняет Document, сохраняет его с
ожидаемой ревизией, проверяет и перерисовывает; `setDropFilter` лишь скрывает
места, окончательную проверку делает Document.

## Пассивный режим

`passive` (атрибут и свойство, с 1.5.0) отдаёт холст странице: оверлей не читает,
не отменяет и не останавливает ни щелчок, ни двойной щелчок, ни клавиши, ни
наведение, ни перетаскивание на холст, поэтому редактор, который хост поставил
в выбранный блок, получает их сам. Список узлов и выбор остаются, рамка выбора
видна; панель действий, места вставки и ручка переноса убираются, дерево выходит
из порядка Tab. Начатая правка строки сохраняется, перенос отменяется. `open`
в пассивном режиме не приходит. Снимите `passive` — оверлей снова берёт ввод с
тем же выбором, и щелчок по выбранному узлу снова шлёт `open`.

```js
overlay.addEventListener('sf-editor-overlay-open', ({detail}) => {
  overlay.passive = true;   // редактор в блоке получает щелчки и клавиши
  startEditing(detail.node, detail.point);
});
editor.addEventListener('done', () => { overlay.passive = false; });
```

## Клавиатура и доступность

Дерево (`role="tree"`): стрелки вверх/вниз — порядок документа, влево — к
родителю, вправо — к первому ребёнку, Home/End, Enter — к панели действий
и `open` для выбранного узла (хост, который открывает, забирает фокус сам),
Escape — назад. Пробел начинает перенос, стрелки выбирают место, Enter кладёт,
Escape отменяет. Выбор и перенос объявляются. Сочетания действий (`shortcut`, см. «Actions»)
проверяются раньше этих клавиш.

Наведение — рамка 1 px без подписи и заливки, выбор — рамка 2 px без оттенка: оттенок
меняет вид содержимого. Место вставки одно: тонкая линия и круглая кнопка «+» 24 px
появляются только у стыка блоков под указателем (примерно 10 px в обе стороны) и
держатся 140 мс после ухода указателя, чтобы до кнопки можно было дотянуться.
Указатель ловит только кнопка, поэтому блоки под линией остаются доступными для
щелчка. На выбранном блоке постоянно ничего не показано; с клавиатуры после панели
идёт одно место вставки за выбранным блоком, оно видно, пока в нём фокус.
`setInsertionTarget` оставляет место, которое хост отметил сам.

Когда новый список узлов меняет их порядок, добавляет или убирает узел, блоки и рамка
одновременно приезжают на место за 180 мс; с `prefers-reduced-motion` движения нет.
Правка текста, меняющая высоту, не анимируется.

Слой лежит ниже drawer и modal
(`--sf-composition-overlay-z-index`), цвета берутся из токенов темы.

## Framed canvas (same-origin iframe)

For a canvas that must stay isolated in its own document — a mail letter, for
example — the overlay works in framed mode: it is drawn over a same-origin
iframe and fed a flat node list instead of a Composition Document. The frame
needs no script of its own (`sandbox="allow-same-origin"` is enough): the
overlay listens to the frame's document from the host page.

```html
<sf-editor-overlay id="overlay" frame="letter" label="Letter"></sf-editor-overlay>
<iframe id="letter" sandbox="allow-same-origin" tabindex="-1" title="Letter"></iframe>
```

```js
await customElements.whenDefined('sf-editor-overlay');
const frame = document.getElementById('letter');
frame.addEventListener('load', () => {
  const doc = frame.contentDocument;
  overlay.setNodes(blocks.flatMap((block) => [
    {id: block.id, kind: 'block', element: doc.querySelector(`[data-block="${block.id}"]`), label: block.title},
    {id: `${block.id}/title`, kind: 'text', parent: block.id, editable: true,
      element: doc.querySelector(`[data-block="${block.id}"] [data-field="title"]`)},
  ]));
});
overlay.setActions([{id: 'move-up', label: 'Up'}, {id: 'move-down', label: 'Down'}, {id: 'duplicate', label: 'Duplicate'}, {id: 'remove', label: 'Delete'}]);
```

`attachFrame(iframe)` binds the overlay from script (the `frame` attribute does
the same by id). A cross-origin frame cannot be read; nothing is drawn over it
and the overlay carries `data-sf-overlay-frame="unreachable"`.

WebKit (Safari) runs no event listener in a document whose frame may not run
script, not even one the host page put there. The overlay checks this on every
frame load. In that case it carries `data-sf-overlay-frame="scriptless"` and
sets `pointer-events: none` on the iframe element (the letter is not touched),
so the pointer goes through to the host page. Whatever lies over the frame keeps
its own clicks. The overlay maps hover, click, double click, and the wheel back
into the frame. A frame that scrolls inside itself scrolls under the wheel, in
either direction and right to left too, while the page around it stays; at the
frame's end the wheel scrolls the page, as it does natively. The overlay measures
the frame on each pointer event, so it finds the frame wherever the page has
moved it. Only while such a frame is bound does the page carry a wheel listener
that may cancel the wheel. Focus stays on the host page, and the overlay reads the frame's
keys there. A frame like this has no inline edit, so its `editable` nodes open
instead. Backspace in the letter never leaves the page, in any engine.

Known limit: in such a frame WebKit cannot select the letter's text by dragging,
because the pointer no longer reaches the frame. The frame is a read-only
preview; text is changed through the node's own editor, not selected in place.

### Node list

`setNodes(nodes, {describe})` takes the nodes in selection order:

- `id` — unique, non-empty string;
- `kind` — the host's kind of node (`block`, `text`, …), the default label;
- `element` — an element inside the frame document, or
- `rect` — `{x, y, width, height}` in frame-document coordinates (the
  element's viewport box plus the frame's scroll), for a part that has no
  element of its own;
- `label` — the toolbar's name and the tree item's name;
- `parent` — the id of another node in the list; nodes with the same parent
  are siblings, and a node without one is on the top level;
- `editable` — allows plain-string inline editing (needs `element`).

The list is checked (`SF.CompositionOverlay.checkOverlayNodes`): an unknown
key, a duplicate id, a missing rect and element or a parent cycle is a
`TypeError`. `describe(node)` returning `{label, icon, badges}` works as with
`setDocument`. The selection survives a new list when its id is still there.
After the frame reloads (a new `srcdoc`), call `setNodes` with the new
document's elements.

### What it draws and raises

- A hover frame under the pointer and a selection frame on click: the
  innermost node (the smallest element or rect) under the pointer wins. A
  click on no node clears the selection. A click never follows a link in the
  frame.
- The toolbar (`setActions`) above the selection, or below it where it has no
  room; `sf-composition-overlay-apply` with `{action, scope: 'entry', ids}` (the
  former `sf-composition-overlay-action` with `{action_id, node_id}` follows until
  2026-12-01).
- One insertion point, at the seam under the pointer among any nodes that are
  siblings (the outer lists first); `sf-composition-overlay-insert` with
  `{parent, parent_id, slot, index}`, where the top level is `parent: ""` and the
  slot is always `"default"`. `setDropFilter((place) => boolean)` hides places the
  host would refuse.
- Dragging by the grip action, as on any canvas: `sf-composition-overlay-move` with
  `{ids, id, parent, position, slot}`, among the node's siblings.
- Plain-string inline editing: Enter on a selected editable node (or a
  double-click) makes its element `contenteditable="plaintext-only"` and
  selects its text. Enter or leaving the field commits, Escape cancels and
  puts the text back. A commit with a changed value raises
  `sf-composition-overlay-change` with `{id, value, previous}` — strings
  with whitespace collapsed (the former `sf-composition-overlay-edit` with
  `{node_id, value, previous}` follows until 2026-12-01). The event is
  cancelable: `preventDefault()` on either puts the previous text back. Otherwise the typed text stays until the host
  re-renders the frame from its model. `edit(id)` starts editing from script.

The overlay never changes the host's model: every event is intent, and the
host updates the letter and re-renders. A host that patches the frame's document
in place rather than reloading it calls `setNodes` afterwards: the nodes glide from
where they were, and the frame never loads.

### Position and sync

Frame coordinates are mapped to the host page through the iframe's position,
its border and padding, a transform or CSS zoom on it or an ancestor, and the
frame's own scroll. The overlay follows the frame's scroll (including scrolled
elements inside it), the frame's and its document's size and the window's size;
the host's scroller carries the overlay's parts when they lie in it, and otherwise
the overlay follows that scroll too. Frames are clipped to the part of the iframe
that shows. A transform changed on an
ancestor is seen by no observer: call `refresh()` after it. Removing the
overlay stops every listener on the frame.

### Keyboard

The tree follows the node list order: ArrowDown and ArrowUp move through the
list, ArrowLeft goes to the parent, ArrowRight to the first child, Home and End
to the ends. The same keys work while focus is inside the frame (after a
click). Enter edits an editable node, otherwise moves to the toolbar. Escape
closes the innermost layer: while editing it cancels the edit (an edit in
progress is an open surface, `isTopOpenSurface`); otherwise it clears the
selection unless another open surface (a popover, a list) is above it. Nodes
are not moved by Space in framed mode: the keys of a host-mapped action (⌥↑, ⌥↓)
do that.

## Интерфейс

Интерфейс — `component.json` (стандарт simai.smart-component 1.3.8), слова —
`lang/`, примеры — `examples.json`. Настройки — свойства элемента: `for`,
`frame`, `accepts`, `label`, `placement`, `actions` (через ту же проверку, что
`setActions`), `messages`, `insertionTarget`. Методы `attach`, `attachFrame`,
`setDocument`, `setNodes`, `setDropFilter`, `setActions`, `setMessages`,
`setInsertionTarget`, `select`, `edit`, `refresh` по-прежнему возвращают
элемент. Публичные переменные: `--sf-composition-overlay-frame-color`,
`--sf-composition-overlay-z-index`,
`--sf-composition-overlay-toolbar-background-color`,
`--sf-composition-overlay-toolbar-radius`, `--sf-composition-overlay-toolbar-gap`.
