import { ComponentObserver } from '../../../core/js/ComponentObserver';
import registerComponent from '../../register-helper';
import { pageText } from '../../../core/js/page-language';
// The words live in the component's language files (localization study LC-4).
import LANG_WORDS from '../lang/index.mjs';
import { watchFabs } from './_fab-checks.js';
// The box that scrolls the button's place (null for the document): in an
// admin shell the work area, not the window (foundation-sticky-and-scroll.md,
// rule 4).
import { scrollerOf } from '../../../core/js/reading-position.js';

const FAB_TEXT = LANG_WORDS;

watchFabs();

class Fab extends ComponentObserver {
  static componentName = 'Fab';
  html = null;
  scrollHandler = this.scrollSetup.bind(this);
  topHandler = this.top.bind(this);
  scrollBox = null;
  watching = false;

  constructor(props) {
    super(props);
    const {
      size = '1',
      type = 'default',
      scheme = 'primary',
      // An upward arrow, not a turned chevron (1.2.0, RG-FAB-5): a turned
      // chevron_left would point down once directional glyphs mirror in a
      // right-to-left part (C151 (3)).
      icon = 'arrow_upward',
    } = this.params || {};
    const className = this.attrs.class || this.attrs.className;
    this.button = document.createElement('button');
    if (this.id) {
      this.button.id = this.id;
    }
    this.button.classList.add(
      'sf-fab',
      'flex',
      'flex-row',
      'flex-nowrap',
      'content-main-center',
      'items-center',
      'z-7',
      'cursor-pointer',
      'transition-bg',
      'fixed',
      'radius-rounded',
      'opacity-0',
      'invisible',
      'block-end-b6',
      'inline-end-b6',
      'md:block-end-c5',
      'md:inline-end-c5',
      `sf-fab--size-${size}`,
      `sf-fab--${type}`,
      `sf-fab--${scheme}`,
    );
    if (className) {
      this.button.classList.add(...`${className}`.split(' ').filter(Boolean));
    }
    Object.entries(this.attrs)
      .filter(([attr]) => !['class', 'className'].includes(attr))
      .forEach(([attr, value]) => {
        if (value === undefined || value === null) {
          return;
        }
        this.button.setAttribute(attr, value);
      });
    if (!this.button.hasAttribute('type')) {
      this.button.setAttribute('type', 'button');
    }
    // A name by default, as the close button has one (C14): the icon alone
    // says nothing to a screen reader. The page's language (ru «Наверх»,
    // en «Back to top»); a caller's aria-label or aria-labelledby wins.
    if (!this.button.hasAttribute('aria-label') && !this.button.hasAttribute('aria-labelledby')) {
      this.button.setAttribute('aria-label', pageText(FAB_TEXT, 'top', document.documentElement, 'sf-fab'));
    }
    this.icon = document.createElement('i');
    this.icon.classList.add(
      'sf-icon',
      'flex',
      'content-main-center',
      'items-center',
    );
    this.icon.setAttribute('aria-hidden', 'true');
    this.icon.textContent = icon;
    this.button.append(this.icon);
    this.template = this.button;
  }

  top() {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    (this.scrollBox ?? window).scrollTo({
      top: 0,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  }

  scrollSetup() {
    if ((this.scrollBox ? this.scrollBox.scrollTop : window.scrollY) > 200) {
      this.button.classList.replace('opacity-0', 'opacity-full');
      this.button.classList.replace('invisible', 'visible');
    } else {
      this.button.classList.replace('opacity-full', 'opacity-0');
      this.button.classList.replace('visible', 'invisible');
    }
  }

  init() {
    this.button.addEventListener('click', this.topHandler);
    this.watchScroll();
    // The button is placed after init: the box that scrolls its place is
    // known once it stands in the page.
    if (!this.button.isConnected) requestAnimationFrame(() => this.watchScroll());
  }

  // Listens to the box that scrolls the button's place, or the window.
  watchScroll() {
    if (!this.button) return;
    const box = this.button.isConnected ? scrollerOf(this.button) : null;
    if (this.watching && box === this.scrollBox) return;
    if (this.watching) (this.scrollBox ?? window).removeEventListener('scroll', this.scrollHandler);
    this.scrollBox = box;
    (box ?? window).addEventListener('scroll', this.scrollHandler, { passive: true });
    this.watching = true;
    this.scrollSetup();
  }

  destroyInternal() {
    if (this.watching) (this.scrollBox ?? window).removeEventListener('scroll', this.scrollHandler);
    this.watching = false;
    this.scrollBox = null;
    this.button.removeEventListener('click', this.topHandler);
  }
}

registerComponent('Fab', Fab);
