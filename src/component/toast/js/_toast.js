import { ComponentObserver } from '../../../core/js/ComponentObserver';
import registerComponent from '../../register-helper';
import { dismissToastElement } from '../dismiss';
import { keepWord, sayAgain } from '../../../core/js/late-words';
// The words live in the component's language files (localization study LC-4):
// one place for every language, as the Smart components keep them.
import LANG_WORDS from '../lang/index.mjs';

const TOAST_TEXT = LANG_WORDS;

const TOAST_SELECTOR = '.sf-toast';
const TOAST_BOUND_FLAG = 'sfToastBound';
// The shared status vocabulary (neutral, info, success, warning, error). The
// words this component used before -- default and primary -- are still taken
// and mean neutral and info (journal class-status-aliases); SF.Toast.show
// refused the new words and drew them as default.
const TOAST_TYPES = new Set(['neutral', 'info', 'success', 'warning', 'error']);
const LEGACY_TOAST_TYPES = { default: 'neutral', primary: 'info' };

function joinClasses(...tokens) {
  return tokens.flat().filter(Boolean).join(' ');
}

function normalizeType(value) {
  const status = LEGACY_TOAST_TYPES[value] ?? value;
  return TOAST_TYPES.has(status) ? status : 'neutral';
}

// An error or a warning never leaves by itself (owner decision C114 (6),
// NS-2; WCAG 2.2.1): it stays until a person closes it, whatever data-duration
// it carries. A success, an info and a neutral message keep their time.
const STAYING_TOAST_TYPES = new Set(['warning', 'error']);

function staysUntilClosed(root) {
  return [...STAYING_TOAST_TYPES].some((status) => root.classList?.contains(`sf-toast--${status}`));
}

function readDuration(root) {
  if (staysUntilClosed(root)) return 0;
  const duration = Number(root.getAttribute('data-duration'));
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function clearToastTimer(root) {
  if (root.__sfToastTimer) window.clearTimeout(root.__sfToastTimer);
  root.__sfToastTimer = null;
}

function startToastTimer(root) {
  clearToastTimer(root);
  if (!root.__sfToastRemaining || root.__sfToastPauseReasons?.size) return;
  root.__sfToastStartedAt = performance.now();
  root.__sfToastTimer = window.setTimeout(() => {
    dismissToast(root, root.__sfToastRemovalTarget || root);
  }, root.__sfToastRemaining);
}

function pauseToastTimer(root, reason) {
  root.__sfToastPauseReasons?.add(reason);
  if (!root.__sfToastTimer) return;
  root.__sfToastRemaining = Math.max(
    0,
    root.__sfToastRemaining - (performance.now() - root.__sfToastStartedAt),
  );
  clearToastTimer(root);
}

// A reason that was not standing changes nothing: started again, the timer
// would run its whole remainder from now (an open stack lays out on every
// change and resumes every message it does not stand).
function resumeToastTimer(root, reason) {
  if (!root.__sfToastPauseReasons?.delete(reason)) return;
  startToastTimer(root);
}

// The action beside the text or under it (Larena LF-4, C115 L3a, C218).
// The sheet puts one action in the row with the text from 24rem of the
// toast's width; the title and the text then wrap at spaces and hyphens in
// the column left beside it. A word -- a run of characters between spaces,
// «a2-remove.test», a long address -- wider than that column would be broken
// inside it to keep the action at the side. The script measures the widest
// word of the title and the text in their own font, and when one does not fit
// the column it marks the toast data-sf-toast-under: the sheet then draws the
// action under the text, as actions-layout="under" does, and the text has the
// toast's whole width. A word wider than that too still breaks (overflow-wrap
// anywhere), only then. The mark is a state of the toast, measured again
// whenever its width changes and when the fonts arrive.
const TOAST_UNDER_ATTRIBUTE = 'data-sf-toast-under';
const TOAST_FIT_TEXT = '.sf-toast-text, .sf-toast-supporting-text';
let toastMeasure = null;
// One fit watch for the page, on a shared global: the class bundle and the
// Smart bundle each carry a copy of this module, and a toast one copy observed
// must be unobserved by the other (GB20, gate 36: the class copy's observer
// kept every Smart toast it had bound after the element left).
const TOAST_FIT = Symbol.for('sf.toast.fit-observer');
const fitObserver = (make) => {
  const shared = globalThis;
  if (!shared[TOAST_FIT] && make) {
    shared[TOAST_FIT] = new ResizeObserver((entries) => {
      for (const entry of entries) fitToastAction(entry.target);
    });
  }
  return shared[TOAST_FIT] ?? null;
};

function widestWord(element) {
  const text = String(element?.textContent || '').trim();
  if (!text) return 0;
  const style = getComputedStyle(element);
  toastMeasure = toastMeasure || document.createElement('canvas').getContext('2d');
  if (!toastMeasure) return 0;
  toastMeasure.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const spacing = Number.parseFloat(style.letterSpacing) || 0;
  let widest = 0;
  for (const word of text.split(/\s+/u)) {
    if (!word) continue;
    widest = Math.max(widest, toastMeasure.measureText(word).width + spacing * word.length);
  }
  return widest;
}

function fitToastAction(root) {
  if (!(root instanceof HTMLElement) || !root.isConnected) return;
  const container = root.querySelector(':scope > .sf-toast-container');
  const wrap = container?.querySelector(':scope > .sf-toast-wrap');
  const bottom = container?.querySelector(':scope > .sf-toast-bottom');
  const single = bottom && bottom.children.length === 1;
  if (!wrap || !single || root.classList.contains('sf-toast--actions-under')) {
    root.removeAttribute(TOAST_UNDER_ATTRIBUTE);
    return;
  }
  // Measured in the sheet's own layout: without the mark the action stands
  // beside the text only where the toast is wide enough (the row).
  const was = root.hasAttribute(TOAST_UNDER_ATTRIBUTE);
  if (was) root.removeAttribute(TOAST_UNDER_ATTRIBUTE);
  let under = false;
  if (getComputedStyle(container).flexDirection === 'row') {
    const column = wrap.clientWidth;
    const words = [...wrap.querySelectorAll(TOAST_FIT_TEXT)].map(widestWord);
    // Half a pixel for the rounding of the column's width.
    under = column > 0 && words.some((width) => width > column + 0.5);
  }
  if (under) root.setAttribute(TOAST_UNDER_ATTRIBUTE, '');
}

function watchToastFit(root) {
  if (typeof ResizeObserver === 'undefined') {
    fitToastAction(root);
    return;
  }
  fitObserver(true).observe(root);
  fitToastAction(root);
  document.fonts?.ready?.then(() => fitToastAction(root));
}

function unwatchToastFit(root) {
  fitObserver(false)?.unobserve(root);
}

function bindToast(root, removalTarget = root) {
  if (!(root instanceof HTMLElement)) return;

  root.__sfToastRemovalTarget = removalTarget instanceof Element ? removalTarget : root;
  // The action's place is measured again on every binding: a toast drawn
  // anew (sf-toast's own render) may carry another title.
  watchToastFit(root);
  if (root.dataset[TOAST_BOUND_FLAG] === '1') return;

  const handleClick = (event) => {
    const trigger = event.target?.closest?.(
      '[data-close], [data-toast-close], [data-action], [data-toast-action]',
    );
    if (!trigger || !root.contains(trigger) || trigger.closest(TOAST_SELECTOR) !== root) return;
    if (trigger.matches(':disabled, [aria-disabled="true"]')) return;

    if (trigger.matches('[data-close], [data-toast-close]')) {
      event.preventDefault();
      dismissToast(root, root.__sfToastRemovalTarget || root, trigger);
      return;
    }

    // A link action without an address is the page's to answer, not a jump
    // to the top.
    if (trigger.matches('a[href="#"]')) event.preventDefault();
    root.dispatchEvent(
      new CustomEvent('sf-toast-action', {
        bubbles: true,
        composed: true,
        detail: {
          action:
            trigger.getAttribute('data-action')
            || trigger.getAttribute('data-toast-action')
            || '',
          toast: root,
          trigger,
        },
      }),
    );
  };

  const handlePointerEnter = () => pauseToastTimer(root, 'pointer');
  const handlePointerLeave = () => resumeToastTimer(root, 'pointer');
  const handleFocusIn = () => pauseToastTimer(root, 'focus');
  const handleFocusOut = (event) => {
    if (!root.contains(event.relatedTarget)) resumeToastTimer(root, 'focus');
  };

  root.addEventListener('click', handleClick);
  root.addEventListener('pointerenter', handlePointerEnter);
  root.addEventListener('pointerleave', handlePointerLeave);
  root.addEventListener('focusin', handleFocusIn);
  root.addEventListener('focusout', handleFocusOut);
  root.__sfToastHandlers = {
    handleClick,
    handlePointerEnter,
    handlePointerLeave,
    handleFocusIn,
    handleFocusOut,
  };
  root.__sfToastPauseReasons = new Set();
  root.__sfToastRemaining = readDuration(root);
  root.dataset[TOAST_BOUND_FLAG] = '1';
  watchPageVisibility();
  // A message raised while the page is out of sight waits for it.
  if (document.hidden) root.__sfToastPauseReasons.add('page-hidden');
  startToastTimer(root);
}

// A message's time runs only while the page is in sight: hidden (another tab,
// a minimised window) every timer stands and resumes with what was left (C50
// call). One listener for the document.
let pageVisibilityWatched = false;
function watchPageVisibility() {
  if (pageVisibilityWatched || typeof document === 'undefined') return;
  pageVisibilityWatched = true;
  document.addEventListener('visibilitychange', () => {
    for (const root of document.querySelectorAll(TOAST_SELECTOR)) {
      if (root.dataset[TOAST_BOUND_FLAG] !== '1') continue;
      if (document.hidden) pauseToastTimer(root, 'page-hidden');
      else resumeToastTimer(root, 'page-hidden');
    }
  });
}

function unbindToast(root) {
  if (!(root instanceof HTMLElement)) {
    return;
  }

  const handlers = root.__sfToastHandlers;
  if (handlers) {
    root.removeEventListener('click', handlers.handleClick);
    root.removeEventListener('pointerenter', handlers.handlePointerEnter);
    root.removeEventListener('pointerleave', handlers.handlePointerLeave);
    root.removeEventListener('focusin', handlers.handleFocusIn);
    root.removeEventListener('focusout', handlers.handleFocusOut);
  }

  clearToastTimer(root);
  unwatchToastFit(root);
  delete root.__sfToastHandlers;
  delete root.__sfToastPauseReasons;
  delete root.__sfToastRemaining;
  delete root.__sfToastStartedAt;
  delete root.__sfToastRemovalTarget;
  delete root.dataset[TOAST_BOUND_FLAG];
}

// The removal target is read after the guard: as a default parameter it was
// read first, and dismiss(null) threw instead of answering false.
function dismissToast(root, removalTarget = null, trigger = null) {
  if (!(root instanceof HTMLElement) || root.classList.contains('closing')) return false;
  removalTarget = removalTarget || root.__sfToastRemovalTarget || root;

  unbindToast(root);
  // A cancelable request (standard 1.3.8 §19.3, §8): a listener that prevents
  // it keeps the toast, bound as it was.
  const allowed = root.dispatchEvent(
    new CustomEvent('sf-toast-close', {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: { toast: root, trigger },
    }),
  );
  if (!allowed) {
    bindToast(root, removalTarget);
    return false;
  }
  return dismissToastElement(root, removalTarget);
}

// What a toast reports is its status (journal record attribute-type-to-status);
// `type` is still read, as the attribute is, until that record leaves. Code
// that had moved to `status` got a default toast from the JS API.
function createToastElement(options = {}) {
  const {
    status,
    type = 'default',
    icon = '',
    title = '',
    supportingText = '',
    actionText = '',
    action = '',
    actions = null,
    link = null,
    closable = true,
    closeLabel,
    duration = 0,
    role = '',
    actionsLayout = 'auto',
  } = options;

  const root = document.createElement('div');
  root.className = joinClasses(
    'sf-toast',
    `sf-toast--${normalizeType(status ?? type)}`,
    // The author's switch (owner 2026-11-13): the action under the text at
    // every width; auto is layout L3a (C115).
    actionsLayout === 'under' ? 'sf-toast--actions-under' : '',
    'flex',
    'items-cross-start',
  );
  if (!STAYING_TOAST_TYPES.has(normalizeType(status ?? type)) && Number.isFinite(Number(duration)) && Number(duration) > 0) {
    root.dataset.duration = String(Number(duration));
  }
  if (role === 'status' || role === 'alert') root.setAttribute('role', role);

  if (icon) {
    const iconNode = document.createElement('i');
    iconNode.className = 'sf-icon';
    iconNode.setAttribute('aria-hidden', 'true');
    iconNode.textContent = icon;
    root.append(iconNode);
  }

  const container = document.createElement('div');
  container.className = 'sf-toast-container flex flex-col flex-1';

  const wrap = document.createElement('div');
  wrap.className = 'sf-toast-wrap flex flex-col';

  if (title) {
    const titleNode = document.createElement('div');
    titleNode.className = 'sf-toast-text';
    titleNode.textContent = title;
    wrap.append(titleNode);
  }

  // Every action is a button (owner decision C126 (1)): one light
  // navigation action (C50, `link`) is the one action button drawn as a link,
  // an <a href> in the button's classes, in the action's place (C115). Undo,
  // retry, extend and two actions are buttons (C35, C46). With `link` the
  // other actions do not apply.
  const linkText = String(link?.text ?? '').trim();
  if (supportingText) {
    const supportingTextNode = document.createElement('div');
    supportingTextNode.className = 'sf-toast-supporting-text';
    supportingTextNode.textContent = supportingText;
    wrap.append(supportingTextNode);
  }

  container.append(wrap);

  const buttons = linkText
    ? [{ text: linkText, action: link.action || 'action', href: link.href || '#', target: link.target }]
    : (Array.isArray(actions) ? actions : [{ text: actionText, action }])
      .filter((one) => String(one?.text ?? '').trim())
      .slice(0, 2);
  if (buttons.length) {
    const bottom = document.createElement('div');
    bottom.className = 'sf-toast-bottom flex items-center';

    buttons.forEach((one) => {
      const actionButton = document.createElement(one.href ? 'a' : 'button');
      if (one.href) {
        actionButton.href = one.href;
        if (one.target) actionButton.target = one.target;
      } else {
        actionButton.type = 'button';
      }
      // The notice's action (owner decision C35; C110 variant E): an unsized
      // low button, tonal surface (tonal on-surface), its label the notice's
      // text size (as the Smart sf-toast).
      actionButton.className = 'sf-button sf-button--tonal sf-button--on-surface sf-button--size-1 sf-button--height-low flex items-cross-center';
      actionButton.setAttribute('data-action', one.action || 'action');
      actionButton.setAttribute('data-toast-action', one.action || 'action');

      const actionTextNode = document.createElement('span');
      actionTextNode.className = 'sf-button-text-container';
      actionTextNode.textContent = String(one.text).trim();

      actionButton.append(actionTextNode);
      bottom.append(actionButton);
    });
    container.append(bottom);
  }

  root.append(container);

  if (closable) {
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    // A size-1 low icon button (C35): 32, compact and phone 28, centred on
    // the first line, its plate hanging out over the inline padding.
    closeButton.className = joinClasses(
      'sf-icon-button',
      'sf-icon-button--close',
      'sf-icon-button--variant-close',
      // sf-button-close, ghost (owner decision C14, RG-CL-3): one close.
      'sf-button-close',
      'sf-button-close--ghost',
      'sf-button-close--on-surface',
      'sf-icon-button--size-1',
      'sf-icon-button--height-low',
      'flex',
      'items-cross-center',
    );
    // The first notice of a page is the first to ask for its word, which comes
    // after it: written again then, in the language of the notice's place.
    if (closeLabel === undefined) keepWord(closeButton, { words: TOAST_TEXT, key: 'close', component: 'sf-toast', attribute: 'aria-label' });
    else closeButton.setAttribute('aria-label', closeLabel);
    closeButton.setAttribute('data-close', '');
    closeButton.setAttribute('data-toast-close', '');

    const close = document.createElement('span');
    close.className = 'sf-close sf-close--size-1 flex content-main-center items-center';
    close.setAttribute('aria-hidden', 'true');
    const closeIcon = document.createElement('span');
    closeIcon.className = 'sf-close-icon';
    close.append(closeIcon);
    closeButton.append(close);
    root.append(closeButton);
  }

  bindToast(root);
  return root;
}

function showToast(target, options = {}) {
  const root =
    typeof target === 'string' ? document.querySelector(target) : target instanceof Element ? target : null;

  if (!(root instanceof Element)) {
    return null;
  }

  const toast = createToastElement(options);
  root.append(toast);
  return toast;
}

function initToastTree(target) {
  if (!(target instanceof Element) && target !== document) return;

  if (target instanceof Element && target.matches?.(TOAST_SELECTOR)) {
    bindToast(target);
  }

  target.querySelectorAll?.(TOAST_SELECTOR).forEach(bindToast);
}

class Toast extends ComponentObserver {
  static componentName = 'Toast';
  html = null;

  constructor(props) {
    super(props);

    const {
      status,
      type = 'default',
      icon = '',
      title = '',
      supportingText = '',
      actionText = '',
      action = '',
      actions = null,
      link = null,
      closable = true,
    } = this.params || {};

    this.template = createToastElement({
      status,
      type,
      icon,
      title,
      supportingText,
      actionText,
      action,
      actions,
      link,
      closable,
      closeLabel: this.params?.closeLabel,
      duration: this.params?.duration,
      role: this.params?.role,
    });

    if (this.id) {
      this.template.id = this.id;
    }
  }

  init() {
    bindToast(this.template);
  }

  destroyInternal() {
    if (!this.template) return;
    unbindToast(this.template);
  }
}

registerComponent('Toast', Toast);

if (typeof window !== 'undefined') {
  window.SF = window.SF || {};
  window.SF.Toast = window.SF.Toast || {};
  window.SF.Toast.bind = bindToast;
  window.SF.Toast.unbind = unbindToast;
  window.SF.Toast.dismiss = dismissToast;
  window.SF.Toast.create = createToastElement;
  window.SF.Toast.show = showToast;
  // A timer stands for as long as any reason holds it (pointer, focus, or the
  // page's own: SF.notify stands every message of an open stack).
  window.SF.Toast.pause = (root, reason = 'page') => root instanceof HTMLElement && pauseToastTimer(root, String(reason));
  window.SF.Toast.resume = (root, reason = 'page') => root instanceof HTMLElement && resumeToastTimer(root, String(reason));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initToastTree(document));
} else {
  initToastTree(document);
}

const toastObserver = new MutationObserver((mutations) => {
  mutations.forEach((mutation) => {
    mutation.addedNodes.forEach((node) => {
      // A node taken out again before its record is read (sf-toast placed
      // and removed in one task) is not bound: its host has already unbound
      // it, and a binding now would keep it in the fit watch for good.
      if (!(node instanceof Element) || !node.isConnected) return;
      initToastTree(node);
      // Placed later than made: the words of its place.
      for (const toast of [node, ...node.querySelectorAll(TOAST_SELECTOR)]) if (toast.matches(TOAST_SELECTOR)) sayAgain(toast);
    });
  });
});

toastObserver.observe(document.documentElement, {
  childList: true,
  subtree: true,
});

export { bindToast, createToastElement, dismissToast, showToast, unbindToast };
