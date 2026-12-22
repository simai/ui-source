import SfBaseElement from '../../core/js/smart-base';
import {elementFromManifest} from '../../core/js/element-manifest';
import {ladderSize} from '../../component/field-size';
import {filesDrop, carriesFiles} from '../../core/js/files-drop.js';
import {FormField, ShownRequired} from '../helpers/form-field';
import {charCount, countAnnouncement} from '../helpers/char-count';
import {layoutActionRow, openRowMenu} from '../../core/js/overflow-row.js';
import {roving} from '../../core/js/roving.js';
import {renderRichTextTemplate} from './js/templates/default';
import {richTextFromPlainText, richTextHref, sanitizeRichText} from './js/rich-text-html.mjs';
import manifest from './component.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).
import './scss/index.scss';

// The marks the toolbar sets: the elements that say them, and the style of
// a run that says the mark is off (the cleaner splits a mark around it).
const MARKS = {
  strong: {selector: 'strong, b', off: ['fontWeight', 'normal']},
  em: {selector: 'em, i', off: ['fontStyle', 'normal']},
};
const markElement = (doc, tag, on) => {
  const element = doc.createElement(on ? tag : 'span');
  if (!on) element.style[MARKS[tag].off[0]] = MARKS[tag].off[1];
  return element;
};
// Content inside the pending marks ({strong?, em?}), strong outside em.
const wrapMarks = (doc, marks, content) => {
  let wrap = content;
  for (const tag of Object.keys(MARKS)) {
    if (marks[tag] === undefined) continue;
    const element = markElement(doc, tag, marks[tag]);
    element.append(wrap);
    wrap = element;
  }
  return wrap;
};

// On a phone -- below the md breakpoint, where core declares
// --sf-breakpoint-md -- a form in a popup is a sheet at the bottom of the
// screen (decision C32), as sf-menu-context reads it.
const onPhone = (doc) => !doc.defaultView?.getComputedStyle(doc.documentElement).getPropertyValue('--sf-breakpoint-md').trim();

// sf-input-rich: a form field whose value is HTML of a small subset -- p, h2,
// h3, h4, strong, em, a[href], ul, ol, li, blockquote, br -- the text type
// html@1 of Larena's properties (js/rich-text-html.mjs is the subset's rule).
//
// From its component.json (standard simai.smart-component 1.3.11 §3, §4, §8,
// §17): the settings are made by core/js/element-manifest.js; the field is
// the form control through ElementInternals, as sf-textarea is, and says
// input while the text changes and change when the person leaves it with a
// changed value. A value set from code, a form reset and a restore say
// nothing.
//
// The value is never trusted: what the page gives, what is pasted or dropped,
// and the editing surface after every keystroke and command go through the
// one cleaner. Every command is the component's own DOM operation (Bold and
// Italic too: the browser's command reads the computed style as the mark),
// its result is cleaned the same way, and undo and redo are the component's
// own history of cleaned states.

const RichTextElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'en',
});

const BLOCK_TAGS = {paragraph: 'p', 'heading-2': 'h2', 'heading-3': 'h3', 'heading-4': 'h4'};
const LEAF_BLOCKS = 'p, h2, h3, h4, li, div';
const HISTORY_LIMIT = 100;
const TYPING_GROUP_MS = 1000;

// The toolbar, in its order. `pressed` names the state that presses it;
// `unavailable` greys it out (aria-disabled, still reachable by the arrows)
// and `reason` is the word that says why, as its tooltip (owner decision
// C184 (2)).
//
// The four block levels are drawn as text, not glyphs: the Framework's icon
// font is Material Icons, which has no paragraph or heading-level icon
// (format_paragraph and format_h2..h6 are Material Symbols only), and a
// missing ligature prints its own name on the button. P, H2, H3 and H4 are
// read in both page languages; the button's name is the word, as everywhere.
const TOOLS = Object.freeze([
  {id: 'paragraph', word: 'paragraph', text: 'P', pressed: 'p', unavailable: (state) => state.inList, reason: 'not-in-list'},
  {id: 'heading-2', word: 'heading-2', text: 'H2', pressed: 'h2', unavailable: (state) => state.inList, reason: 'not-in-list'},
  {id: 'heading-3', word: 'heading-3', text: 'H3', pressed: 'h3', unavailable: (state) => state.inList, reason: 'not-in-list'},
  {id: 'heading-4', word: 'heading-4', text: 'H4', pressed: 'h4', unavailable: (state) => state.inList, reason: 'not-in-list'},
  {id: 'bold', word: 'bold', icon: 'format_bold', pressed: 'strong', key: 'B', shortcut: 'Control+B Meta+B'},
  {id: 'italic', word: 'italic', icon: 'format_italic', pressed: 'em', key: 'I', shortcut: 'Control+I Meta+I'},
  {id: 'link', word: 'link', icon: 'link', pressed: 'link', key: 'K', shortcut: 'Control+K Meta+K', popup: 'dialog'},
  {id: 'bulleted-list', word: 'bulleted-list', icon: 'format_list_bulleted', pressed: 'ul'},
  {id: 'numbered-list', word: 'numbered-list', icon: 'format_list_numbered', pressed: 'ol'},
  {id: 'quote', word: 'quote', icon: 'format_quote', pressed: 'blockquote'},
  {id: 'undo', word: 'undo', icon: 'undo', key: 'Z', shortcut: 'Control+Z Meta+Z', unavailable: (state) => !state.canUndo, reason: 'nothing-to-undo'},
  {id: 'redo', word: 'redo', icon: 'redo', key: 'Shift+Z', shortcut: 'Control+Shift+Z Meta+Shift+Z Control+Y', unavailable: (state) => !state.canRedo, reason: 'nothing-to-redo'},
]);

// ------------------------------------------------------------ the caret
//
// A place in the editor as a count of units -- characters, line breaks and
// block starts (each leaf block after the first) -- so it survives the
// cleaner rewriting the surface: cleaning never changes the text, the
// breaks or the blocks a person sees.

function units(root, visit) {
  let first = true;
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        if (visit({kind: 'text', node: child, length: child.data.length}) === false) return false;
      } else if (child.nodeType === 1) {
        if (child.matches(LEAF_BLOCKS)) {
          if (!first && visit({kind: 'block', node: child}) === false) return false;
          first = false;
        }
        if (child.localName === 'br') {
          if (visit({kind: 'br', node: child}) === false) return false;
        } else if (walk(child) === false) return false;
      }
    }
    return true;
  };
  walk(root);
}

function offsetOf(root, container, offset) {
  if (!root.contains(container)) return null;
  const doc = root.ownerDocument;
  const point = doc.createRange();
  point.setStart(container, offset);
  point.collapse(true);
  let count = 0;
  units(root, (unit) => {
    if (unit.kind === 'text') {
      if (unit.node === container) {
        count += offset;
        return false;
      }
      if (point.comparePoint(unit.node, unit.length) <= 0) count += unit.length;
      else return false;
    } else if (unit.kind === 'br') {
      const parent = unit.node.parentNode;
      const index = Array.prototype.indexOf.call(parent.childNodes, unit.node);
      if (point.comparePoint(parent, index + 1) <= 0) count += 1;
      else return false;
    } else if (point.comparePoint(unit.node, 0) <= 0) {
      count += 1;
    } else {
      return false;
    }
    return true;
  });
  return count;
}

function pointAt(root, target) {
  let count = 0;
  let found = null;
  let last = null;
  units(root, (unit) => {
    if (unit.kind === 'text') {
      if (target <= count + unit.length) {
        found = [unit.node, target - count];
        return false;
      }
      count += unit.length;
      last = [unit.node, unit.length];
    } else if (unit.kind === 'br') {
      const parent = unit.node.parentNode;
      const index = Array.prototype.indexOf.call(parent.childNodes, unit.node);
      if (target === count) {
        found = [parent, index];
        return false;
      }
      count += 1;
      last = [parent, index + 1];
    } else {
      count += 1;
      last = [unit.node, 0];
    }
    return true;
  });
  return found || last || [root, 0];
}

// ------------------------------------------------------------ the element

class SfRichText extends ShownRequired(FormField(RichTextElement)) {
  static get props() {
    return {
      ...super.props,
      rootClass: {attribute: 'root-class', default: ''},
    };
  }

  constructor() {
    super();
    this._loaded = false;
    this._loadedAttribute = null;
    this._history = [];
    this._historyIndex = -1;
    this._lastTyping = 0;
    this._muted = false;
    this._dispatching = false;
    this._roving = 'levels';
    this._toolsOut = [];
    this._state = {canUndo: false, canRedo: false};
    this._lastSelection = null;
    this._committed = '';
    this._link = {value: '', error: '', existing: false, selection: null, pending: null, placement: 'bottom-start'};
    this._dragFromSelf = false;
    this._sheet = null;
    this._countLevel = '';
    this._countSaid = '';
    this._countDrawn = null;
    // The count follows the text (C141 (1)): with a limit, an edit redraws
    // the count and, at a threshold, the frame. The editing surface is never
    // drawn by the template, so the redraw leaves the text and the caret.
    this.addEventListener('input', () => {
      if (this.maxlength) this.requestComponentUpdate('count');
    });
  }

  // ---------------------------------------------------------- settings

  get size() {
    return ladderSize(this.getAttribute('size'));
  }

  get effectiveDisabled() {
    return Boolean(this.disabled || this.sfFormDisabled);
  }

  get editor() {
    return this.querySelector('.sf-rich-text-editor');
  }

  /** The value: the subset's HTML, "" when there is no text. */
  get value() {
    const editor = this.editor;
    if (editor && this._loaded) return sanitizeRichText(editor, {mode: 'value'});
    return sanitizeRichText(this.getAttribute('value') || '', {mode: 'value'});
  }

  set value(next) {
    const clean = sanitizeRichText(next === null || next === undefined ? '' : String(next), {mode: 'value'});
    if (next === null || next === undefined) this.removeAttribute('value');
    else this.setAttribute('value', clean);
    // The value the field already holds, given back, is no new value: the
    // text, the caret and the history stay (_holdsValue).
    if (this._holdsValue(clean)) this._loadedAttribute = this.getAttribute('value') ?? '';
    else this._load(clean);
    this.sfSyncFormState();
  }

  focusDelegate() {
    return this.editor;
  }

  // ---------------------------------------------------------- form

  fieldValidity() {
    const missing = Boolean(this.required) && !this.effectiveDisabled && this.value === '';
    // Past the limit the field is too long (C141 (1)): the form is not sent,
    // and the text is kept whole.
    const count = this.sfCount();
    const over = !missing && count.over && !this.effectiveDisabled;
    const message = missing ? this.sfWord('value-missing') : over ? this.sfTooLongMessage(count) : '';
    return {valueMissing: missing, tooLong: over, message, anchor: this.editor};
  }

  // ---------------------------------------------------------- the count

  /** The characters of the text a person reads: the value without its markup. */
  textLength() {
    const editor = this.editor;
    if (editor && this._loaded) return editor.textContent.length;
    const source = this.getAttribute('value') || '';
    if (!source) return 0;
    const template = this.ownerDocument.createElement('template');
    template.innerHTML = sanitizeRichText(source, {mode: 'value'});
    return template.content.textContent.length;
  }

  // The count against maxlength (helpers/char-count.js, sf-chat-composer's
  // rule): shown from 80 % of the limit or always with `counter`.
  sfCount() {
    return charCount(this.textLength(), this.maxlength, {always: Boolean(this.counter)});
  }

  sfTooLongMessage(count) {
    return this.sfWord('too-long', {vars: {max: count.limit}});
  }

  // form.reset(): the default back, without events.
  fieldReset() {
    this._load(this.getAttribute('value') || '');
  }

  fieldRestore(state) {
    if (typeof state === 'string') this.value = state;
  }

  // ---------------------------------------------------------- drawing

  templateContext() {
    const props = this.getPropsContext();
    const count = this.sfCount();
    this._countDrawn = count.length;
    const said = countAnnouncement(count, this._countLevel, this._countSaid, (state) => (
      state.over ? this.sfTooLongMessage(state) : this.sfWord('count-text', {vars: {count: state.length, max: state.limit}})
    ));
    this._countLevel = said.level;
    this._countSaid = said.said;
    return this.createTemplateContext({
      ...props,
      size: this.size,
      appearance: this.appearance,
      // The form's disabled fieldset counts too, so the drawn state is not the
      // `disabled` getter's: it travels under its own name.
      fieldDisabled: this.effectiveDisabled,
      value: this.value,
      readonly: Boolean(this.readonly),
      required: Boolean(this.required),
      // The page's error, or the required one a failed form check shows
      // (ShownRequired, C55 F1 / TR-15: as sf-input-textarea 1.8.0).
      invalid: this.sfShownInvalid(this.invalid) || count.over,
      errorMessage: this.sfShownMessage(this.invalid, props.errorMessage),
      rows: this.rows,
      maxRows: this.maxRows,
      tools: this.toolList(),
      state: this._state,
      overflow: this.overflowMore ? 'more' : 'wrap',
      level: Object.keys(BLOCK_TAGS).find((id) => this._state[BLOCK_TAGS[id]]) || 'paragraph',
      roving: this._roving,
      linkValue: this._link.value,
      linkError: this._link.error,
      linkExisting: this._link.existing,
      linkPlacement: this._link.placement,
      ariaLabel: this.getAttribute('aria-label') || '',
      count: count.shown ? this.sfWord('count-text', {vars: {count: count.length, max: count.limit}}) : '',
      countOver: count.over,
      countSaid: this._countSaid,
      counted: Boolean(count.limit),
      component: this,
    });
  }

  get rows() {
    const value = Math.trunc(this.getNumberAttr('rows', 6));
    return value > 0 ? value : 6;
  }

  get maxRows() {
    const value = Math.trunc(this.getNumberAttr('maxRows', 0));
    return value > 0 ? Math.max(value, this.rows) : null;
  }

  // The shortcut in the tooltip names both keyboards, so the markup is the
  // same on every platform (and in the first-paint snapshot).
  toolList() {
    return TOOLS.map((tool) => ({...tool, keys: tool.key ? `Ctrl+${tool.key} / \u2318${tool.key}` : ''}));
  }

  template() {
    return renderRichTextTemplate(this.templateContext());
  }

  onConnected() {
    const signal = this.sfScope;
    this.ownerDocument.addEventListener('selectionchange', () => this._onSelectionChange(), {signal});
    this.addEventListener('sf-popover-open', (event) => this._onLinkOpen(event), {signal});
    this.addEventListener('sf-popover-opened', () => this._onLinkOpened(), {signal});
    this.addEventListener('sf-popover-closed', (event) => this._onLinkClosed(event), {signal});
    // A link editor open while the window crosses the breakpoint becomes
    // what the screen makes it: the sheet on a phone, anchored again wider.
    this.ownerDocument.defaultView?.addEventListener('resize', () => {
      if (this._popover()?.open) this._placeLinkPanel();
    }, {signal});
  }

  onDisconnected() {
    this._lowerLinkPanel();
    // The toolbar's roving keys watch the bar (a MutationObserver): given
    // back with the element, made again on the next drawing (GB20,
    // instance-scope gate 36).
    this._toolbarRow?.keys.destroy();
    this._toolbarRow = null;
    this._toolbarObserver?.disconnect();
    this._toolbarObserver = null;
    this._toolbarObserved = null;
  }

  // ─── «Ещё» (owner decision C155, R233) ────────────────────────────────────
  // overflow="more" (the default): the toolbar keeps one row and its groups
  // leave for ⋯ at its end when they do not fit -- whole, with their
  // separator, the highest data-sf-priority first (undo and redo, then the
  // lists and the quote, then bold, italic and link); the text levels stay,
  // and beside ⋯ alone in a field too narrow for their word they are shortened
  // with an ellipsis, as a current tab is (C54). ⋯
  // lists the tools that left with their icons, names and shortcuts, a
  // pressed one checked (C155 (6)); ⋯ itself is never pressed.
  get overflowMore() {
    return this.getAttribute('overflow') !== 'wrap';
  }

  _observeToolbar(bar) {
    if (!bar || !this.overflowMore || typeof ResizeObserver === 'undefined') {
      this._toolbarObserver?.disconnect();
      this._toolbarObserved = null;
      return;
    }
    if (this._toolbarObserved === bar) return;
    this._toolbarObserver ??= new ResizeObserver(() => this._layoutToolbar());
    this._toolbarObserver.disconnect();
    // The frame's width is the row's room; the groups' boxes widen when the
    // icon face or the sheet arrives later.
    this._toolbarObserver.observe(bar.parentElement);
    for (const group of bar.querySelectorAll(':scope > .sf-rich-text-group')) this._toolbarObserver.observe(group);
    this._toolbarObserved = bar;
  }

  _layoutToolbar() {
    const bar = this.querySelector('.sf-rich-text-toolbar');
    const more = bar?.querySelector(':scope > .sf-rich-text-more');
    if (!bar || !more) return;
    const groups = [...bar.querySelectorAll(':scope > .sf-rich-text-group')];
    const separators = [...bar.querySelectorAll(':scope > .sf-rich-text-separator:not(.sf-rich-text-more-separator)')];
    // Only the levels never leave: the second group of priority 1 was pinned
    // too, so in a field narrower than both the row ran past the frame, ⋯ with
    // it. The levels are measured at their whole word.
    const units = groups.map((element, at) => ({element, rank: Number(element.dataset.sfPriority) || at + 1, pin: at === 0, group: at}));
    bar.removeAttribute('data-sf-row-squeezed');
    const {out, fits} = layoutActionRow({
      row: bar,
      units,
      more,
      moreSeparator: bar.querySelector(':scope > .sf-rich-text-more-separator'),
      separators: separators.map((element, at) => ({element, after: at})),
      outClass: 'sf-rich-text-out',
    });
    this._toolsOut = out.flatMap((at) => [...groups[at].querySelectorAll('button.sf-rich-text-tool')].map((button) => button.dataset.sfTool));
    bar.toggleAttribute('data-sf-row-squeezed', !fits);
    bar.setAttribute('data-sf-row-laid', '');
    this._anchorLink();
    // The roving stop stays on a tool the row shows.
    const shown = this._tools();
    if (!shown.some((button) => button.dataset.sfTool === this._roving)) this._setRoving(shown[0]);
  }

  // The link editor hangs from the link button, and from ⋯ while the button's
  // group is in it; the frame's resize with the editor open moves it.
  _anchorLink() {
    const popover = this._popover();
    if (!popover) return null;
    const more = this._toolsOut?.includes('link') ? this.querySelector('.sf-rich-text-toolbar > .sf-rich-text-more') : null;
    if ((popover.anchor ?? null) !== more) popover.anchor = more;
    return more ?? popover.querySelector('[data-sf-tool="link"]');
  }

  // A menu button of the toolbar (the levels, ⋯): the standard menu under it.
  _openToolMenu(button) {
    const id = button.dataset.sfTool;
    const state = this._state;
    const size = ({'1/3': '1/2', '1/2': '1/2'})[this.size] || '1';
    if (id === 'levels') {
      const current = Object.keys(BLOCK_TAGS).find((level) => state[BLOCK_TAGS[level]]) || 'paragraph';
      const entries = Object.keys(BLOCK_TAGS).map((level) => ({
        id: level, text: this.sfWord(level), kind: 'radio', checked: level === current, disabled: Boolean(state.inList) || undefined,
      }));
      return openRowMenu(this, {anchor: button, entries, label: this.sfWord('text-level'), size, select: (level) => this.runCommand(level)});
    }
    const tools = this.toolList();
    const entries = [];
    let lastGroup = null;
    for (const toolId of this._toolsOut) {
      const tool = tools.find((one) => one.id === toolId);
      const element = this.querySelector(`.sf-rich-text-toolbar button.sf-rich-text-tool[data-sf-tool="${toolId}"]`);
      if (!tool || !element) continue;
      const group = element.closest('.sf-rich-text-group');
      if (lastGroup && group !== lastGroup) entries.push({type: 'separator'});
      lastGroup = group;
      const entry = {id: tool.id, text: this.sfWord(tool.word), icon: tool.icon};
      if (tool.key) entry.shortcut = `mod+${tool.key.toLowerCase()}`;
      if (tool.pressed) {
        entry.kind = 'check';
        entry.checked = Boolean(state[tool.pressed]);
      }
      if (tool.unavailable?.(state)) entry.disabled = true;
      entries.push(entry);
    }
    return openRowMenu(this, {anchor: button, entries, label: this.sfWord('more'), size, select: (toolId) => this.runCommand(toolId)});
  }

  afterRender() {
    const bar = this.querySelector('.sf-rich-text-toolbar');
    this._observeToolbar(bar);
    if (bar && this.overflowMore) this._layoutToolbar();
    this._toolbarKeys()?.refresh();
    const editor = this.editor;
    if (!editor) return;
    if (editor.__sfRichText !== this) this._bindEditor(editor);
    const attribute = this.getAttribute('value') ?? '';
    if (!this._loaded || attribute !== this._loadedAttribute) {
      if (this._holdsValue(attribute)) this._loadedAttribute = attribute;
      else this._load(attribute);
    }
    this._syncEmpty();
    this.sfSyncFormState();
  }

  _bindEditor(editor) {
    editor.__sfRichText = this;
    const signal = this.sfScope;
    const on = (type, handler) => editor.addEventListener(type, handler, {signal});
    on('beforeinput', (event) => this._onBeforeInput(event));
    on('input', (event) => this._onInput(event));
    on('compositionstart', () => this._onCompositionStart());
    on('compositionend', (event) => this._onCompositionEnd(event));
    on('keydown', (event) => this._onKeydown(event));
    on('paste', (event) => this._onPaste(event));
    on('dragstart', () => { this._dragFromSelf = true; });
    on('dragend', () => { this._dragFromSelf = false; });
    on('drop', (event) => this._onDrop(event));
    // Files from the computer (FO1-4): the editor takes no files, so a file
    // dropped on it is refused through the one files-drop reading (the no
    // cursor, and the browser does not open the file in place of the page).
    // Text and markup dropped keep _onDrop.
    const files = filesDrop(editor, {mark: false, disabled: () => true});
    signal?.addEventListener?.('abort', () => files.stop(), {once: true});
    on('focus', () => {
      try {
        this.ownerDocument.execCommand('defaultParagraphSeparator', false, 'p');
      } catch {
        // A browser without the command keeps its own; the cleaner wraps it.
      }
    });
  }

  // ---------------------------------------------------------- loading

  // Puts a value on the surface, cleaned, and starts the history there. Says
  // nothing: a value set from code, a reset and a restore are not edits.
  _load(html) {
    const editor = this.editor;
    if (!editor) return;
    editor.innerHTML = sanitizeRichText(String(html ?? ''), {mode: 'editor'});
    this._loaded = true;
    this._loadedAttribute = this.getAttribute('value') ?? '';
    this._history = [{html: editor.innerHTML, selection: null}];
    this._historyIndex = 0;
    this._lastTyping = 0;
    this._pending = null;
    this._committed = this.value;
    this._syncEmpty();
    this._updateState();
    // A value from code or a reset says no input: the count follows it here.
    if (this.maxlength && this._countDrawn !== editor.textContent.length) this.requestComponentUpdate('count');
  }

  // A host that keeps the value (a lit template's value=${...} fed from the
  // field's own input, sf-property-view's html edit) writes back what the
  // person just typed. Cleaned, it is the value the surface holds: loading it
  // again would rewrite the surface, drop the history and put the caret at the
  // start, so the next key lands first ("zyx" for x, y, z). Only a value that
  // differs from the surface is loaded.
  _holdsValue(html) {
    if (!this._loaded || !this.editor) return false;
    return sanitizeRichText(String(html ?? ''), {mode: 'value'}) === this.value;
  }

  _syncEmpty() {
    const editor = this.editor;
    if (!editor) return;
    const empty = editor.textContent === '' && editor.children.length <= 1 && !editor.querySelector('li, blockquote, h2, h3, h4');
    editor.toggleAttribute('data-empty', empty);
  }

  // ---------------------------------------------------------- selection

  _range() {
    const selection = this.ownerDocument.getSelection();
    const editor = this.editor;
    if (!selection?.rangeCount || !editor) return null;
    const range = selection.getRangeAt(0);
    return editor.contains(range.startContainer) && editor.contains(range.endContainer) ? range : null;
  }

  _saveSelection() {
    const range = this._range();
    const editor = this.editor;
    if (!range || !editor) return null;
    return {
      start: offsetOf(editor, range.startContainer, range.startOffset),
      end: offsetOf(editor, range.endContainer, range.endOffset),
    };
  }

  _restoreSelection(saved) {
    const editor = this.editor;
    if (!saved || !editor) return;
    const doc = this.ownerDocument;
    const range = doc.createRange();
    const [startNode, startOffset] = pointAt(editor, saved.start);
    const [endNode, endOffset] = pointAt(editor, saved.end ?? saved.start);
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    const selection = doc.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  _onSelectionChange() {
    const range = this._range();
    if (!range) return;
    if (!this._inComposition) this._caretIntoMark(range);
    this._lastSelection = this._saveSelection();
    this._updateState();
  }

  // A caret on a mark's end edge -- at the block's level right after a bold
  // run, or at the start of the text after it -- is a place the browser types
  // into the mark, while the state read there said plain (E1; C12: the state
  // is the one aria-pressed says). It is put at the end of the mark's text,
  // the same character, so Bold reads the place the text goes.
  _caretIntoMark(range) {
    if (!range.collapsed) return;
    const {startContainer: node, startOffset: offset} = range;
    let before = null;
    if (node.nodeType === 1) before = node.childNodes[offset - 1] ?? null;
    else if (node.nodeType === 3 && offset === 0) before = node.previousSibling;
    if (!before || before.nodeType !== 1 || !before.matches?.('strong, b, em, i, span')) return;
    const doc = this.ownerDocument;
    const walker = doc.createTreeWalker(before, 4);
    let last = null;
    for (let text = walker.nextNode(); text; text = walker.nextNode()) last = text;
    if (!last?.data.length) return;
    const caret = doc.createRange();
    caret.setStart(last, last.data.length);
    caret.collapse(true);
    const selection = doc.getSelection();
    selection.removeAllRanges();
    selection.addRange(caret);
  }

  _within(node, selector) {
    const editor = this.editor;
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    const found = element?.closest?.(selector);
    return found && found !== editor && editor?.contains(found) ? found : null;
  }

  // The node the selection's format is read from: where a caret stands, or
  // the first text a selection covers (a selection that starts at the end of
  // one text node is about the next).
  _startNode(range) {
    if (!range) return null;
    const container = range.startContainer;
    if (!range.collapsed) {
      const walker = this.ownerDocument.createTreeWalker(range.commonAncestorContainer, 4);
      let node = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer : walker.nextNode();
      for (; node; node = walker.nextNode()) {
        if (!range.intersectsNode(node)) continue;
        if (node === range.startContainer && range.startOffset >= node.data.length) continue;
        if (node === range.endContainer && range.endOffset === 0) continue;
        if (node.data.length) return node;
      }
    }
    if (container.nodeType === 1) return container.childNodes[range.startOffset] || container;
    return container;
  }

  _updateState() {
    const range = this._range();
    const node = this._startNode(range);
    const block = node ? this._within(node, 'p, h2, h3, h4, li') : null;
    const item = node ? this._within(node, 'li') : null;
    // Bold and Italic say the marks alone, or the marks the next typing
    // takes at a caret: never the computed style, which in a heading (bold
    // by its type) said bold on every word.
    const mark = (tag) => this._pendingMark(tag, range) ?? Boolean(node && this._within(node, MARKS[tag].selector));
    const next = {
      p: block?.localName === 'p',
      h2: block?.localName === 'h2',
      h3: block?.localName === 'h3',
      h4: block?.localName === 'h4',
      strong: mark('strong'),
      em: mark('em'),
      link: Boolean(node && this._within(node, 'a')),
      ul: item?.parentElement?.localName === 'ul',
      ol: item?.parentElement?.localName === 'ol',
      blockquote: Boolean(node && this._within(node, 'blockquote')),
      inList: Boolean(item),
      canUndo: this._historyIndex > 0,
      canRedo: this._historyIndex < this._history.length - 1,
    };
    const changed = Object.keys(next).some((key) => next[key] !== this._state[key]);
    this._state = next;
    if (changed) this.requestComponentUpdate('selection');
  }

  // The marks the next typing takes at a caret where Bold or Italic was
  // pressed ({at, strong?, em?}); forgotten once the caret moves.
  _pendingMarks(range = this._range()) {
    if (!this._pending) return null;
    // A composition moves the caret with its text: the marks stand until it
    // ends, and Bold and Italic stay pressed meanwhile (M1, M2).
    if (this._inComposition) return this._pending;
    if (!range?.collapsed || this._saveSelection()?.start !== this._pending.at) {
      this._pending = null;
      return null;
    }
    return this._pending;
  }

  _pendingMark(tag, range) {
    return this._pendingMarks(range)?.[tag];
  }

  // ---------------------------------------------------------- cleaning

  // The surface through the cleaner; rewritten only when cleaning changed
  // it, with the caret kept in its place.
  _clean(selection = this._saveSelection()) {
    const editor = this.editor;
    if (!editor) return;
    const clean = sanitizeRichText(editor, {mode: 'editor'});
    if (clean !== editor.innerHTML) {
      editor.innerHTML = clean;
      if (selection) this._restoreSelection(selection);
    }
    this._syncEmpty();
  }

  _record({typing = false} = {}) {
    const editor = this.editor;
    if (!editor) return;
    const html = editor.innerHTML;
    const selection = this._saveSelection();
    const now = Date.now();
    const top = this._history[this._historyIndex];
    if (top && top.html === html) {
      top.selection = selection;
      return;
    }
    const grouped = typing && this._lastTyping && now - this._lastTyping < TYPING_GROUP_MS
      && this._historyIndex > 0 && this._historyIndex === this._history.length - 1;
    if (grouped) {
      this._history[this._historyIndex] = {html, selection};
    } else {
      this._history.splice(this._historyIndex + 1);
      this._history.push({html, selection});
      if (this._history.length > HISTORY_LIMIT) this._history.shift();
      this._historyIndex = this._history.length - 1;
    }
    this._lastTyping = typing ? now : 0;
  }

  _say(inputType) {
    const editor = this.editor;
    if (!editor) return;
    this._dispatching = true;
    try {
      const InputEventClass = globalThis.InputEvent || globalThis.Event;
      editor.dispatchEvent(new InputEventClass('input', {bubbles: true, composed: true, inputType}));
    } finally {
      this._dispatching = false;
    }
  }

  // An edit the component makes: run it on the person's selection, clean the
  // result, keep the caret, record it and say input once.
  _edit(change, inputType, {selection = 'before'} = {}) {
    const editor = this.editor;
    if (!editor || this.effectiveDisabled || this.readonly) return false;
    const doc = this.ownerDocument;
    const returnTo = doc.activeElement && doc.activeElement !== editor && this.contains(doc.activeElement) ? doc.activeElement : null;
    // From the toolbar by the keyboard: the text takes focus for the command
    // and the selection the person left in it comes back.
    if (doc.activeElement !== editor) {
      editor.focus({preventScroll: true});
      if (this._lastSelection) this._restoreSelection(this._lastSelection);
    }
    if (!this._range()) this._restoreSelection(this._lastSelection ?? {start: 0, end: 0});
    const before = editor.innerHTML;
    const saved = selection === 'before' ? this._saveSelection() : null;
    this._muted = true;
    try {
      change();
    } catch (error) {
      this.reportComponentError(error, `edit ${inputType}`);
    } finally {
      this._muted = false;
    }
    this._clean(selection === 'before' ? saved : this._saveSelection());
    if (selection === 'before' && saved) this._restoreSelection(saved);
    this._lastSelection = this._saveSelection();
    if (editor.innerHTML !== before) {
      this._record();
      this._say(inputType);
    }
    this._updateState();
    returnTo?.focus?.({preventScroll: true});
    return true;
  }

  // ---------------------------------------------------------- typing

  _onBeforeInput(event) {
    if (this._muted) return;
    switch (event.inputType) {
      case 'historyUndo':
        event.preventDefault();
        this.undo();
        return;
      case 'historyRedo':
        event.preventDefault();
        this.redo();
        return;
      case 'formatBold':
        event.preventDefault();
        this.runCommand('bold');
        return;
      case 'insertText':
        if (this._pending && event.data) this._typePending(event);
        return;
      case 'formatItalic':
        event.preventDefault();
        this.runCommand('italic');
        return;
      default:
        // No other format is in the subset: underline, strike, colours,
        // alignment and indent are refused rather than cleaned away later.
        if (String(event.inputType).startsWith('format')) event.preventDefault();
    }
  }

  // Text typed at a caret where Bold or Italic was pressed: it takes the
  // pending marks (a mark off is a run of normal style the cleaner splits
  // the mark around).
  _typePending(event) {
    const range = this._range();
    const pending = this._pendingMarks(range);
    this._pending = null;
    if (!pending || !range) return;
    event.preventDefault();
    const doc = this.ownerDocument;
    const text = doc.createTextNode(event.data);
    range.insertNode(wrapMarks(doc, pending, text));
    const caret = doc.createRange();
    caret.setStart(text, text.data.length);
    caret.collapse(true);
    const selection = doc.getSelection();
    selection.removeAllRanges();
    selection.addRange(caret);
    this._afterTyping('insertText');
    this._say('insertText');
  }

  _onCompositionStart() {
    this._composing = this._pendingMarks();
    this._inComposition = true;
    this._composedFrom = this.editor?.innerHTML ?? '';
  }

  // Composed text (an IME) cannot be inserted by hand: the browser writes
  // it. The marks pending when the composition started go round it once it
  // ends, as typed text takes them; a composition that did not end at the
  // pending caret plus its text keeps the text plain. A cancelled one (no
  // text, the caret back where it began) keeps the marks pending (M1).
  _onCompositionEnd(event) {
    const pending = this._composing;
    const before = this._composedFrom;
    this._composing = null;
    this._inComposition = false;
    this._composedFrom = null;
    this._pending = null;
    const text = String(event.data ?? '');
    const editor = this.editor;
    const end = this._saveSelection();
    const collapsed = Boolean(end && end.start === end.end);
    if (pending && !text && collapsed && end.start === pending.at) this._pending = pending;
    if (!pending || !text || !editor || !collapsed || end.start - text.length !== pending.at) {
      this._afterTyping('insertCompositionText');
      this._sayComposed(before);
      return;
    }
    const doc = this.ownerDocument;
    const range = doc.createRange();
    const [startNode, startOffset] = pointAt(editor, pending.at);
    const [endNode, endOffset] = pointAt(editor, end.start);
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    if (range.toString() !== text) {
      this._afterTyping('insertCompositionText');
      this._sayComposed(before);
      return;
    }
    range.insertNode(wrapMarks(doc, pending, range.extractContents()));
    this._clean(end);
    this._restoreSelection(end);
    this._afterTyping('insertCompositionText');
    this._sayComposed(before);
  }

  // One input that is not composing after every composition that changed
  // the text, marks or none (M3): a listener that skips composing inputs, as
  // many do, still hears an IME's edit. It waits one task: a browser that
  // says the commit itself after compositionend (WebKit) is that input, and
  // the component's is not sent. A cancel that left the text as it was says
  // nothing, as nothing changed.
  _sayComposed(before) {
    const editor = this.editor;
    if (!editor || editor.innerHTML === before) return;
    const turn = {said: false};
    this._composedSay = turn;
    setTimeout(() => {
      if (this._composedSay !== turn) return;
      this._composedSay = null;
      if (!turn.said) this._say('insertCompositionText');
    }, 0);
  }

  _onInput(event) {
    // The browser's own input while a command runs: the command says input
    // once, after cleaning.
    if (this._muted) {
      event.stopImmediatePropagation();
      return;
    }
    if (this._dispatching) return;
    if (event.isComposing) return;
    if (this._composedSay) this._composedSay.said = true;
    this._afterTyping(event.inputType);
  }

  _afterTyping(inputType = '') {
    this._clean();
    this._record({typing: /^(insertText|insertCompositionText|deleteContentBackward|deleteContentForward)$/u.test(inputType)});
    this._lastSelection = this._saveSelection();
    this._updateState();
  }

  _onKeydown(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = String(event.key || '').toLowerCase();
    const run = (command) => {
      event.preventDefault();
      this.runCommand(command);
    };
    if (key === 'b' && !event.shiftKey) run('bold');
    else if (key === 'i' && !event.shiftKey) run('italic');
    else if (key === 'k' && !event.shiftKey) run('link');
    else if (key === 'z' && event.shiftKey) run('redo');
    else if (key === 'z') run('undo');
    else if (key === 'y') run('redo');
  }

  // ---------------------------------------------------------- paste and drop

  _cleanTransfer(data) {
    const html = data?.getData?.('text/html') || '';
    if (html) return sanitizeRichText(html, {mode: 'value'});
    return richTextFromPlainText(data?.getData?.('text/plain') || '', {mode: 'value'});
  }

  // Cleaned HTML in place of the selection: the first paragraph joins the
  // text at the caret, what follows stands as blocks (the cleaner splits the
  // paragraph around them, so the text after the caret follows the last).
  _insertClean(clean, inputType, marks = null) {
    if (!clean) return;
    this._edit(() => {
      const range = this._range();
      if (!range) return;
      const doc = this.ownerDocument;
      range.deleteContents();
      // An empty line's <br> is the caret's place holder, not content.
      const block = this._within(range.startContainer, 'p, h2, h3, h4, li');
      if (block && block.textContent === '' && !block.querySelector('ul, ol')) {
        block.replaceChildren();
        range.setStart(block, 0);
        range.collapse(true);
      }
      const template = doc.createElement('template');
      // The string is the subset's own output: nothing in it runs or loads.
      template.innerHTML = clean;
      // Plain text pasted at a caret with pending marks takes them, as typed
      // text does (M4): each paragraph's text inside the marks.
      if (marks) {
        for (const block of [...template.content.children]) {
          if (block.localName !== 'p' || !block.firstChild) continue;
          const content = doc.createDocumentFragment();
          content.append(...block.childNodes);
          block.append(wrapMarks(doc, marks, content));
        }
      }
      const nodes = [...template.content.childNodes];
      const fragment = doc.createDocumentFragment();
      nodes.forEach((node, index) => {
        if (index === 0 && node.localName === 'p') fragment.append(...node.childNodes);
        else fragment.append(node);
      });
      const last = fragment.lastChild;
      if (!last) return;
      range.insertNode(fragment);
      const after = doc.createRange();
      after.setStartAfter(last);
      after.collapse(true);
      const selection = doc.getSelection();
      selection.removeAllRanges();
      selection.addRange(after);
    }, inputType, {selection: 'after'});
  }

  _onPaste(event) {
    event.preventDefault();
    if (this.effectiveDisabled || this.readonly) return;
    const data = event.clipboardData;
    // Rich paste keeps its own marks; plain text takes the pending ones.
    const marks = data?.getData?.('text/html') ? null : this._pendingMarks();
    this._insertClean(this._cleanTransfer(data), 'insertFromPaste', marks);
  }

  _onDrop(event) {
    // A move inside the editor is the browser's; its result is cleaned as
    // typing is.
    if (this._dragFromSelf || carriesFiles(event)) return;
    event.preventDefault();
    if (this.effectiveDisabled || this.readonly) return;
    const doc = this.ownerDocument;
    const editor = this.editor;
    let range = null;
    if (doc.caretRangeFromPoint) range = doc.caretRangeFromPoint(event.clientX, event.clientY);
    else if (doc.caretPositionFromPoint) {
      const position = doc.caretPositionFromPoint(event.clientX, event.clientY);
      if (position) {
        range = doc.createRange();
        range.setStart(position.offsetNode, position.offset);
        range.collapse(true);
      }
    }
    editor.focus({preventScroll: true});
    if (range && editor.contains(range.startContainer)) {
      const selection = doc.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    this._insertClean(this._cleanTransfer(event.dataTransfer), 'insertFromDrop');
  }

  // ---------------------------------------------------------- commands

  /**
   * Runs a toolbar command on the current selection: paragraph, heading-2,
   * heading-3, heading-4, bold, italic, link, bulleted-list, numbered-list,
   * quote, undo, redo. Answers whether it ran.
   */
  runCommand(id) {
    if (this.effectiveDisabled || this.readonly) return false;
    if (BLOCK_TAGS[id]) return this._edit(() => this._setBlock(BLOCK_TAGS[id]), 'formatBlock');
    if (id === 'bold') return this._edit(() => this._toggleMark('strong'), 'formatBold');
    if (id === 'italic') return this._edit(() => this._toggleMark('em'), 'formatItalic');
    if (id === 'bulleted-list') return this._edit(() => this._toggleList('ul'), 'insertUnorderedList');
    if (id === 'numbered-list') return this._edit(() => this._toggleList('ol'), 'insertOrderedList');
    if (id === 'quote') return this._edit(() => this._toggleQuote(), 'formatBlock');
    if (id === 'undo') return this.undo();
    if (id === 'redo') return this.redo();
    if (id === 'link') return this.openLink();
    return false;
  }

  undo() {
    if (this._historyIndex <= 0) return false;
    this._historyIndex -= 1;
    this._applyHistory('historyUndo');
    return true;
  }

  redo() {
    if (this._historyIndex >= this._history.length - 1) return false;
    this._historyIndex += 1;
    this._applyHistory('historyRedo');
    return true;
  }

  _applyHistory(inputType) {
    this._pending = null;
    const editor = this.editor;
    const entry = this._history[this._historyIndex];
    if (!editor || !entry) return;
    editor.innerHTML = entry.html;
    if (this.ownerDocument.activeElement !== editor && !this.contains(this.ownerDocument.activeElement)) editor.focus({preventScroll: true});
    if (entry.selection) this._restoreSelection(entry.selection);
    this._lastTyping = 0;
    this._lastSelection = entry.selection;
    this._syncEmpty();
    this._say(inputType);
    this._updateState();
  }

  _selectedBlocks() {
    const editor = this.editor;
    const range = this._range();
    if (!editor || !range) return [];
    const all = [...editor.querySelectorAll('p, h2, h3, h4, li')].filter((block) => range.intersectsNode(block));
    return all.filter((block) => !all.some((other) => other !== block && block.contains(other)));
  }

  _setBlock(tag) {
    const blocks = this._selectedBlocks().filter((block) => block.localName !== 'li');
    const target = tag !== 'p' && blocks.length && blocks.every((block) => block.localName === tag) ? 'p' : tag;
    for (const block of blocks) {
      if (block.localName === target) continue;
      const next = this.ownerDocument.createElement(target);
      next.append(...block.childNodes);
      block.replaceWith(next);
    }
  }

  // Bold and Italic set the mark themselves. The browser's command reads
  // the computed style as the mark: in a heading (bold by its type) it saw
  // bold everywhere and took no mark, and at a caret its typing style was
  // lost when the edit put the caret back. All the selected text marked: the
  // mark comes off; otherwise it goes on. At a caret the mark waits for the
  // typed text.
  _toggleMark(tag) {
    const range = this._range();
    if (!range) return;
    const doc = this.ownerDocument;
    const {selector} = MARKS[tag];
    if (range.collapsed) {
      const pending = this._pendingMarks(range);
      const marked = pending?.[tag] ?? Boolean(this._within(this._startNode(range), selector));
      this._pending = {...pending, at: this._saveSelection().start, [tag]: !marked};
      return;
    }
    this._pending = null;
    const root = range.commonAncestorContainer;
    const texts = [];
    if (root.nodeType === 3) texts.push(root);
    else {
      const walker = doc.createTreeWalker(root, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (range.intersectsNode(node)) texts.push(node);
    }
    const {startContainer, startOffset, endContainer, endOffset} = range;
    const parts = [];
    for (const text of texts) {
      const from = text === startContainer ? startOffset : 0;
      const to = text === endContainer ? endOffset : text.data.length;
      if (to > from) parts.push({text, from, to});
    }
    if (!parts.length) return;
    const on = !parts.every(({text}) => this._within(text, selector));
    for (const part of parts) {
      let {text} = part;
      if (part.to < text.data.length) text.splitText(part.to);
      if (part.from > 0) text = text.splitText(part.from);
      const wrap = markElement(doc, tag, on);
      text.replaceWith(wrap);
      wrap.append(text);
    }
  }

  _toggleList(type) {
    const doc = this.ownerDocument;
    const blocks = this._selectedBlocks();
    if (!blocks.length) return;
    const items = blocks.filter((block) => block.localName === 'li');
    if (items.length === blocks.length && items.every((item) => item.parentElement?.localName === type)) {
      // Off: the items become paragraphs, the list split around them.
      for (const item of items) {
        const list = item.parentElement;
        const after = [];
        for (let next = item.nextSibling; next; next = next.nextSibling) after.push(next);
        if (after.length) {
          const tail = doc.createElement(list.localName);
          tail.append(...after);
          list.after(tail);
        }
        const paragraph = doc.createElement('p');
        const nested = [...item.children].filter((child) => child.localName === 'ul' || child.localName === 'ol');
        nested.forEach((child) => child.remove());
        paragraph.append(...item.childNodes);
        list.after(paragraph, ...nested);
        item.remove();
        if (!list.children.length) list.remove();
      }
      return;
    }
    if (items.length === blocks.length) {
      // The other kind of list: the lists change kind.
      for (const list of new Set(items.map((item) => item.parentElement))) {
        if (list.localName === type) continue;
        const next = doc.createElement(type);
        next.append(...list.childNodes);
        list.replaceWith(next);
      }
      return;
    }
    for (const block of blocks) {
      if (block.localName === 'li') continue;
      const item = doc.createElement('li');
      item.append(...block.childNodes);
      const previous = block.previousElementSibling;
      if (previous?.localName === type) {
        previous.append(item);
      } else {
        const list = doc.createElement(type);
        list.append(item);
        block.before(list);
      }
      block.remove();
    }
  }

  _toggleQuote() {
    const editor = this.editor;
    const blocks = this._selectedBlocks();
    if (!blocks.length) return;
    const quotes = blocks.map((block) => this._within(block, 'blockquote'));
    if (quotes.every(Boolean)) {
      for (const quote of new Set(quotes)) quote.replaceWith(...quote.childNodes);
      return;
    }
    const top = (node) => {
      let current = node;
      while (current.parentElement && current.parentElement !== editor) current = current.parentElement;
      return current;
    };
    const first = top(blocks[0]);
    const last = top(blocks[blocks.length - 1]);
    const quote = this.ownerDocument.createElement('blockquote');
    first.before(quote);
    for (let node = first; node;) {
      const next = node.nextSibling;
      quote.append(node);
      if (node === last) break;
      node = next;
    }
  }

  // ---------------------------------------------------------- links

  _popover() {
    return this.querySelector('.sf-rich-text-link');
  }

  /** Opens the link editor on the selection (Mod+K, the link button). */
  openLink() {
    if (this.effectiveDisabled || this.readonly) return false;
    const popover = this._popover();
    if (!popover?.show) return false;
    popover.show();
    return true;
  }

  _onLinkOpen(event) {
    if (event.target !== this._popover()) return;
    if (this.effectiveDisabled || this.readonly) {
      event.preventDefault();
      return;
    }
    if (!this._range() && this._lastSelection) {
      this.editor?.focus({preventScroll: true});
      this._restoreSelection(this._lastSelection);
    }
    const range = this._range();
    const anchor = range ? this._within(range.startContainer, 'a') : null;
    // The editor hangs from the side of the button with room for it: the
    // popover places, it does not move a surface back into the window.
    const popover = this._popover();
    const button = this._anchorLink();
    const box = button?.getBoundingClientRect();
    const width = this.ownerDocument.documentElement.clientWidth;
    const surface = popover?.querySelector(':scope > [slot="content"]');
    // The wide form's step (C32): the field, its hint and two buttons of the
    // field's size stand in one row (R121). The token is in rem; it was read
    // as a bare number, 24 px of room, so the editor never turned to the end.
    const rem = parseFloat(globalThis.getComputedStyle?.(this.ownerDocument.documentElement).fontSize || '16') || 16;
    const token = (surface && globalThis.getComputedStyle?.(surface).getPropertyValue('--sf-popup-form-wide-width').trim()) || '';
    const room = (token.endsWith('rem') ? parseFloat(token) * rem : parseFloat(token)) || rem * 24;
    const placement = box && box.left + room > width && box.right - room >= 0 ? 'bottom-end' : 'bottom-start';
    popover?.setAttribute('placement', placement);
    this._link = {
      value: anchor?.getAttribute('href') || '',
      error: '',
      existing: Boolean(anchor),
      selection: this._saveSelection() ?? this._lastSelection,
      pending: null,
      placement,
    };
    this.requestComponentUpdate('link');
  }

  /**
   * The link editor on a phone is a sheet at the bottom of the screen (C32,
   * RT-02): the surface says data-sf-sheet, which the field's sheet draws,
   * and goes into the top layer through core's positioning, so no box of the
   * page clips it or becomes its containing block. Wider, it hangs from the
   * link button again.
   */
  _placeLinkPanel() {
    const surface = this._popover()?.querySelector(':scope > [slot="content"]');
    if (!surface) return;
    const sheet = onPhone(this.ownerDocument);
    if (sheet === Boolean(this._sheet) && this._sheet?.surface === surface) return;
    this._lowerLinkPanel();
    if (!sheet) return;
    surface.setAttribute('data-sf-sheet', '');
    const lower = globalThis.SF?.Position?.liftToTopLayer?.(surface) ?? null;
    this._sheet = {surface, lower};
  }

  _lowerLinkPanel() {
    const sheet = this._sheet;
    if (!sheet) return;
    this._sheet = null;
    sheet.lower?.();
    sheet.surface.removeAttribute('data-sf-sheet');
  }

  _onLinkOpened() {
    this._placeLinkPanel();
    // After the popover shows its content and this element drew the field.
    requestAnimationFrame(() => {
      const input = this.querySelector('.sf-rich-text-link-input');
      const control = input?.querySelector('input') || input;
      control?.focus?.();
      control?.select?.();
    });
  }

  _linkInputValue() {
    const input = this.querySelector('.sf-rich-text-link-input');
    const control = input?.querySelector('input');
    return String(control?.value ?? input?.value ?? '');
  }

  applyLinkFromPanel() {
    const raw = this._linkInputValue().trim();
    const href = richTextHref(raw);
    if (!href) {
      this._link = {...this._link, value: raw, error: this.sfWord('link-invalid')};
      this.requestComponentUpdate('link');
      return false;
    }
    this._link = {...this._link, value: href, error: '', pending: {href}};
    this._popover()?.close?.({reason: 'api'});
    return true;
  }

  removeLinkFromPanel() {
    this._link = {...this._link, error: '', pending: {remove: true}};
    this._popover()?.close?.({reason: 'api'});
    return true;
  }

  onLinkPanelEvent(event) {
    // The address field's own input and change are not the field's.
    event.stopPropagation();
    if (event.type === 'input' && this._link.error) {
      this._link = {...this._link, error: ''};
      this.requestComponentUpdate('link');
    }
  }

  onLinkPanelKeydown(event) {
    event.stopPropagation();
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      this.applyLinkFromPanel();
    }
  }

  _onLinkClosed(event) {
    if (event.target !== this._popover()) return;
    const reason = event.detail?.reason;
    this._lowerLinkPanel();
    const {pending, selection} = this._link;
    this._link = {value: '', error: '', existing: false, selection: null, pending: null, placement: this._link.placement};
    this.requestComponentUpdate('link');
    // A press outside belongs to wherever it landed.
    if (reason === 'outside') return;
    // The popover gives focus back to its trigger as it closes; the person
    // goes on typing, so the caret goes back to the text after that.
    setTimeout(() => {
      const editor = this.editor;
      if (!editor) return;
      editor.focus({preventScroll: true});
      if (selection) this._restoreSelection(selection);
      if (pending?.href) this._edit(() => this._setLink(pending.href), 'insertLink', {selection: 'after'});
      else if (pending?.remove) this._edit(() => this._removeLink(), 'insertLink');
    }, 0);
  }

  _setLink(href) {
    const doc = this.ownerDocument;
    const range = this._range();
    if (!range) return;
    const anchor = this._within(range.startContainer, 'a');
    if (anchor) {
      anchor.setAttribute('href', href);
      const after = doc.createRange();
      after.selectNodeContents(anchor);
      after.collapse(false);
      doc.getSelection().removeAllRanges();
      doc.getSelection().addRange(after);
      return;
    }
    const link = doc.createElement('a');
    link.setAttribute('href', href);
    if (range.collapsed) {
      link.textContent = href.replace(/^(mailto|tel):/u, '');
    } else {
      const fragment = range.extractContents();
      fragment.querySelectorAll('a').forEach((inner) => inner.replaceWith(...inner.childNodes));
      link.append(fragment);
    }
    range.insertNode(link);
    const after = doc.createRange();
    after.setStartAfter(link);
    after.collapse(true);
    doc.getSelection().removeAllRanges();
    doc.getSelection().addRange(after);
  }

  _removeLink() {
    const range = this._range();
    const anchor = range ? this._within(range.startContainer, 'a') : null;
    if (anchor) anchor.replaceWith(...anchor.childNodes);
  }

  // ---------------------------------------------------------- toolbar

  // The tools a person reaches: not disabled, not out of the row (C155).
  _tools() {
    return [...this.querySelectorAll('.sf-rich-text-toolbar button.sf-rich-text-tool:not([disabled])')]
      .filter((button) => !button.closest('.sf-rich-text-out'));
  }

  // The toolbar's keys are core's roving helper (owner decision C184 (1)-(3)):
  // one Tab stop that comes back to the tool the person left, the arrows in
  // the row's direction (right-to-left too), Home and End, the walk wrapping;
  // an unavailable tool stays in the walk with its reason.
  _toolbarKeys() {
    const bar = this.querySelector('.sf-rich-text-toolbar');
    if (!bar) return null;
    if (this._toolbarRow?.bar !== bar) {
      this._toolbarRow?.keys.destroy();
      const keys = roving(bar, {
        items: 'button.sf-rich-text-tool',
        out: '.sf-rich-text-out, [hidden], [inert]',
        onMove: (button) => { this._roving = button.dataset.sfTool; },
      });
      const remembered = bar.querySelector(`button.sf-rich-text-tool[data-sf-tool="${this._roving}"]`);
      if (remembered && !remembered.disabled) keys.set(remembered);
      this._toolbarRow = {bar, keys};
    }
    return this._toolbarRow.keys;
  }

  _setRoving(button) {
    if (!button) return;
    this._roving = button.dataset.sfTool;
    this._toolbarKeys()?.set(button);
  }

  // A press on a tool keeps the caret and the selection in the text.
  onToolbarMouseDown(event) {
    if (event.target?.closest?.('button.sf-rich-text-tool')) event.preventDefault();
  }

  onToolbarClick(event) {
    const button = event.target?.closest?.('button.sf-rich-text-tool');
    if (!button || button.disabled) return;
    const id = button.dataset.sfTool;
    this._setRoving(button);
    // The link button is the popover's trigger: the popover opens itself.
    if (id === 'link') return;
    if (button.getAttribute('aria-disabled') === 'true') return;
    if (id === 'levels' || id === 'more') {
      this._openToolMenu(button);
      return;
    }
    this.runCommand(id);
  }

  // ---------------------------------------------------------- focus and change

  onRootPointerDown(event) {
    if (event.target?.closest?.('.sf-rich-text-editor')) this.querySelector('.sf-rich-text')?.classList.add('sf-rich-text--pointer-focus');
  }

  // Leaving the field with a changed value is change, once, as a textarea
  // says it; moving between the toolbar, the link editor and the text is not.
  onRootFocusOut(event) {
    const next = event.relatedTarget;
    if (next && this.contains(next)) return;
    this.querySelector('.sf-rich-text')?.classList.remove('sf-rich-text--pointer-focus');
    const value = this.value;
    if (value === this._committed) return;
    this._committed = value;
    this.editor?.dispatchEvent(new Event('change', {bubbles: true, composed: true}));
  }
}

SfRichText.define('sf-input-rich');

export default SfRichText;
