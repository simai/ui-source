import './public-path';
// The text faces the page needs, started before anything else runs, so a
// quick network brings Inter in before the first frame (core/js/text-fonts.js).
import './text-fonts.js';
import './internal.js';
import './core-modules.js';
import './aliases.js';
// Dated tag aliases: SF.tags answers for a renamed element's old names
// from the first script on (core/js/tag-aliases.js).
import './tag-aliases.js';
import './rule';
import './mask';
import './composition/index.mjs';
// The composition editor words are a chunk of their own, fetched by
// SF.Composition.loadEditorWords() on a page that draws an editor form, not
// part of every page (localization study LC-1, 2026-11-14).
import {setEditorWordsLoader} from './composition/editor-words-runtime.mjs';
setEditorWordsLoader(() => import(/* webpackChunkName: "core-editor-words" */ './composition/editor-words.mjs'));
// Every language but ru and en is a pack of its own, fetched only by a page
// that speaks it (owner decision C177, 2026-11-14): core/js/language-packs.js.
import {installLanguagePacks} from './language-packs.js';
installLanguagePacks();
// The language registry for applications (SIMAI localization standard 1.0
// §3, §7): SF.locales lists the languages and takes the system's language to
// a registry code (core/js/locales.js).
import './locales.js';
import './assembly/index.mjs';
import './position.js';
import './preferences.js';
// What a person asked this site to look like (owner decision C196): the root
// attributes, the motion mark and the skip link, before anything draws.
import './display-settings.js';
import './region-navigation.js';
import './fragment-refresh.js';
import './workspace.js';
import './effects.js';
// Component sets: SF.package(name) before the Loader has started, and the
// set declaration helpers the Loader uses (core/js/sets.js).
import './sets.js';
import './on-view.js';
import './notify.js';
import './sanitize.js';
// What every set formats, switches and copies by one rule (reuse audit
// 2026-11-02, findings 6, 7, 11): SF.format, SF.breakpoints, SF.copyText.
// SF.format is published here, by core alone: the format modules have no
// top-level side effects, so a bundle carries only the helpers it calls
// (core.runtime 1.28.0).
import {publishFormat} from './format.js';
import './breakpoints.js';
// The two device words, layout (the place's width) and pointer (coarse or
// fine), and the item scope `devices` (study S-A, q-7097831f9f): SF.device.
import {markPageLayout} from './device.js';
// The page's layout word on <html> (data-sf-layout, PHONE_BELOW of the page),
// written by core alone as it boots and followed on resize: printed items of
// the other layout wait hidden by it (GB20 I3), and compact density below
// 60rem reads it with a fine pointer (C435).
if (typeof document !== 'undefined') markPageLayout(document);
// A held touch, shared by lists, cards and boards (study S-A (4)): SF.longPress.
import './long-press.js';
import './clipboard.js';
// What a copy says, one feedback for sf-button-copy and the attribute route
// data-sf-copy (owner decision C48, 2026-11-11): SF.copyFeedback.
import './copy-feedback.js';
// Copy on click for code in running text, where a container opts in with
// data-sf-code-copy (owner, 2026-11-07, R024): SF.codeCopy.
import './code-copy.js';
// A link that opens a new tab shows arrow_outward and says «(откроется в
// новой вкладке)» to a screen reader (owner decision C186 (3)): SF.newTabLink.
import './new-tab-link.js';
// The page's one menu of actions (owner decision C184 (4)): SF.menu.open.
import {publishMenu} from './menu-open.js';
// The page's one registry of keyboard shortcuts, its parser and formatter
// (owner decision 2026-12-10, shortcuts study): SF.shortcuts.
import {publishShortcuts} from './shortcuts/registry.mjs';
// The reading position of a scrolling column (duplication audit 2026-11-03,
// A-6): SF.readingPosition, which sf-list-feed and sf-list keep a place by.
import './reading-position.js';
// The one scrollbar of every scrolling area (owner decision C210): a drawn
// bar over the room the native bar keeps, SF.scrollbars.
import './scrollbars.js';
// The glyphs a person chooses from (duplication audit 2026-11-03, A-1):
// SF.icons.choices.
import './icon-choices.js';
// Registered glyphs, mirroring and the unknown-name check every icon slot
// shares (owner decision C151): SF.icons.register.
import './icon-glyphs.js';
import {installReady} from './ready.js';
import {applyRememberedIconSubset} from './icon-subset-memory.js';
import pageStorage from './page-storage.js';
import {installEarlyPort} from './early-port.js';
import {installData} from './data/install.mjs';
import {installPackageRegistration, packageModule, packageModuleId} from './package-modules.js';
import {holdUndefinedElements, installPendingTags} from './pending-tags.js';
import {
  createPreloaderContent,
  DEFAULT_PRELOADER,
  getPreloaderBackground,
  getPreloaderColor,
  pageHasPreloadedModules,
  pageShowsContent,
  startPreloaderMotion,
  stopPreloaderMotion,
  watchForContent,
} from './preloader';

// SF.format, before anything below can be asked to format.
publishFormat();
publishMenu();
publishShortcuts();

// The shared Smart runtime: core/js/smart-base.js, a script of its own beside
// core.js, holding the modules the Smart bundles are built against (they carry
// no lit or smart-base of their own). Asked for by the bundles and by the
// Loader as soon as it queues a Smart element. A page that included the script
// by hand already has it.
if (typeof window !== 'undefined') {
  window.SF = window.SF || {};
  const SF = window.SF;
  // SF.deprecations.warn, the console switch for old names (a page sets it
  // to true): there and false from the start, unless the page set it first.
  // Core alone writes it, so the bundles' own copies of deprecations.js stay
  // as they are.
  if (SF.deprecations && !('warn' in SF.deprecations)) SF.deprecations.warn = false;
  // SF.ready, before the Loader chunk is even asked for (simai/ui-source#16).
  installReady(window);
  // The ports declared on elements (data-sf-port islands): their first calls
  // leave now, while the components' code is still on its way (stand 27).
  installEarlyPort(window);
  // SF.Data, the shared data client (sf.data 1.0): the format's islands
  // (data-sf-data) are read here and a placeholder island's read leaves now;
  // the client itself is the chunk core-data, fetched by SF.Data.load().
  installData(window, {load: () => import(/* webpackChunkName: "core-data" */ './data/index.mjs')});
  if (!SF.loadRuntime) {
    let loading = null;
    const coreScript = () => [...document.scripts]
      .find((script) => /\/core\/js\/core(?:\.min)?\.js(?:[?#]|$)/u.test(script.src));
    const runtimeScript = () => [...document.scripts]
      .find((script) => /\/core\/js\/smart-base(?:\.min)?\.js(?:[?#]|$)/u.test(script.src));
    SF.loadRuntime = () => {
      if (loading) return loading;
      if (SF.__internal.runtimeModules) {
        SF.__internal.runtimeSettled = true;
        loading = Promise.resolve(SF.__internal.runtimeModules);
      } else {
        loading = new Promise((resolve, reject) => {
          SF.__internal.runtimeArrived = (modules) => {
            SF.__internal.runtimeSettled = true;
            resolve(modules);
          };
          // Included by hand (a <script> of the runtime on the page, run or
          // not yet): it calls runtimeArrived when it runs. A second copy
          // would be a second set of shared modules.
          if (runtimeScript()) return;
          const core = coreScript();
          if (!core) return; // included by hand: it calls runtimeArrived when it runs
          const script = document.createElement('script');
          // The same form as Core's own file, beside it.
          script.src = core.src.replace(/core(\.min)?\.js(?=[?#]|$)/u, (match, min) => `smart-base${min || ''}.js`);
          script.async = true;
          script.addEventListener('error', () => reject(new Error(`SF runtime: ${script.src} did not load`)));
          document.head.append(script);
        });
      }
      SF.__internal.runtimeLoading = loading;
      return loading;
    };
    // A bundle asks with the runtime ABI it was built against (ui-builder
    // libs/sharedRuntime.js); one built against another ABI is refused, loudly
    // (core/js/runtime.js checkRuntimeAbi), not handed modules it does not know.
    SF.runtimeModule = (id, abi) => SF.loadRuntime().then((modules) => {
      const have = SF.__internal.runtimeAbi;
      if (abi !== undefined && abi !== null && abi !== have) {
        const error = new Error(`SF runtime: a bundle built for runtime ABI ${abi} asks for "${id}"; this page's runtime is ABI ${have ?? 'unknown'}. Rebuild the package against the SIMAI Framework release the page runs.`);
        console.error(error);
        throw error;
      }
      if (!modules[id]) throw new Error(`SF runtime: no shared module "${id}"`);
      return modules[id];
    });
    // A package module (`<package>/<module>`, core/js/package-modules.js) comes
    // from the package's own core bundle, not from the runtime script: it is
    // answered from the one registry on the shared global, waiting for the
    // package's core when it has not run yet.
    const coreLookup = SF.runtimeModule;
    SF.runtimeModule = (id, abi) => (packageModuleId(id) ? packageModule(id, abi) : coreLookup(id, abi));
    installPackageRegistration(SF.runtimeModule, () => Object.keys(SF.__internal.runtimeModules || {}));
    // A page that already holds a Smart part (printed by the server, waiting
    // for its definition) preloads the runtime now, with Core, rather than
    // when the Loader's own chunk arrives and queues the part (stand 25): the
    // bytes are fetched early, the script runs when the Loader asks for it.
    // Running it early as well let the bundles define their elements before
    // the page's sheets arrived, and the first paint went unseen (first-paint
    // gate 24, admin-head and document-browser at 390 and 1280).
    const smartPartWaiting = () => {
      for (const element of document.querySelectorAll(':not(:defined)')) {
        if (element.localName.startsWith('sf-')) return true;
      }
      return false;
    };
    const startEarly = () => {
      if (SF.__internal.runtimeModules || runtimeScript() || !smartPartWaiting()) return;
      const core = coreScript();
      if (!core) return;
      const href = core.src.replace(/core(\.min)?\.js(?=[?#]|$)/u, (match, min) => `smart-base${min || ''}.js`);
      if ([...document.querySelectorAll('link[rel="preload"]')].some((link) => link.href === href)) return;
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'script';
      link.href = href;
      document.head.append(link);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startEarly, {once: true});
    else startEarly();
    // A Smart bundle the page included itself before core.js found no
    // SF.runtimeModule and waits for sf-runtime-ready (ui-builder
    // libs/sharedRuntime.js); the runtime runs when something asks for it.
    // The Loader asks when it queues a part, and its scan passes a
    // data-sf-observer="ignore" region by, so a page whose parts all stand in
    // such regions -- a documentation example, a loader wrap -- had its own
    // bundles wait for good and its elements never defined (2026-11-11,
    // acceptance of fix/bare-glyphs-tail N4). The page asked for those
    // elements by including their code, so once the Loader is ready (the
    // moment it would have asked, so the first paint is the same) a bundle
    // still waiting has the runtime started for it. A Smart part with no
    // bundle on the page is still not loaded from an ignored region.
    const handBundleWaiting = () => [...document.scripts]
      .some((script) => /\/smart\/[^/]+\/js\/[^/]+?(?:\.min)?\.js(?:[?#]|$)/u.test(script.src));
    window.addEventListener('sf-loader-ready', () => {
      if (SF.__internal.runtimeModules || SF.__internal.runtimeLoading) return;
      if (!handBundleWaiting() || !smartPartWaiting()) return;
      SF.loadRuntime().catch((error) => console.warn('[SIMAI Framework] the shared runtime did not load', error));
    }, {once: true});
  }
}

// Icons wait for the subset font. The icons stylesheet declares the full
// Material Symbols font so a page without the runtime still draws its icons,
// and a browser fetches a declared font for any text set in it -- an icon at
// font-size 0, waiting for its glyph, included. So every first visit paid for
// the full font (409 KB) that the subset replaces a moment later, and the
// subset's own wait for document.fonts.ready waited on it too. While the
// attribute stands, icons are set in the subset family instead; the loader
// lifts it once the subset font or the full-font fallback is in place, and a
// timer lifts it on a page where neither ever comes.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const configValue = window.SF_BOOT_CONFIG?.icons?.enabled;
  const globalValue = window.SF_ICON_SUBSET_ENABLED;
  const subsetEnabled = typeof configValue === 'boolean'
    ? configValue
    : typeof globalValue === 'boolean' ? globalValue : true;
  const root = document.documentElement;
  if (subsetEnabled && root && !root.hasAttribute('data-sf-icons')) {
    root.setAttribute('data-sf-icons', 'subset-pending');
    setTimeout(() => {
      if (root.getAttribute('data-sf-icons') === 'subset-pending') {
        root.removeAttribute('data-sf-icons');
      }
    }, 6000);
  }
  // The subset the last page on this origin drew with goes in now, before
  // any component renders, with a preload for its font: on a warm cache the
  // header's icon buttons draw their glyphs from their first frame instead of
  // waiting for the subset request (icon-subset-memory.js).
  if (subsetEnabled && document.head) {
    try {
      applyRememberedIconSubset({win: window, doc: document, storage: pageStorage()});
    } catch {
      /* Nothing remembered is nothing lost: the Loader asks as before. */
    }
  }
  // The subset is asked for once the page is ready; opening the connection
  // now takes its DNS, TCP and TLS (some 350 ms to icons.simai.io) off that
  // request. The fetch and the font are both anonymous CORS requests, which
  // is the connection a crossorigin preconnect opens.
  if (subsetEnabled && document.head) {
    try {
      const host = new URL(
        window.SF_BOOT_CONFIG?.icons?.subsetHost
          || window.SF_ICON_SUBSET_HOST
          || 'https://icons.simai.io',
        document.baseURI,
      ).origin;
      if (host !== window.location.origin
        && !document.head.querySelector(`link[rel="preconnect"][href="${host}"]`)) {
        const link = document.createElement('link');
        link.rel = 'preconnect';
        link.href = host;
        link.crossOrigin = 'anonymous';
        document.head.appendChild(link);
      }
    } catch {
      /* A host that is not a URL is the request's problem, not the hint's. */
    }
  }
}

(() => {
  const PLACEHOLDER_MARK = 'sf-shortcode ';
  const CDN_FALLBACK = 'https://cdn.jsdelivr.net/gh/simai/ui@main/distr/';

  if (!window.SF_BOOT_CONFIG) {
    window.SF_BOOT_CONFIG = {};
  }
  if (typeof window.SF_BOOT_CONFIG.preloader === 'undefined') {
    window.SF_BOOT_CONFIG.preloader = {
      wrap: null,
      preloaderActive: false,
    };
  }

  // The Loader is on the page (2026-11-04): the icons sheet then leaves the
  // icons to the Loader's sf-icon-loaded; without it the sheet draws them
  // once the font is in (component/icons, core.css's hold on unloaded icons).
  if (document.documentElement) document.documentElement.setAttribute('data-sf-loader', '');

  // The page's spinner look (simai/ui-source#11): SF_BOOT_CONFIG.spinner names
  // it as data-sf-spinner on html would, and is written there unless the page
  // has written its own. The spinner sheet does the rest.
  const spinnerLook = window.SF_BOOT_CONFIG.spinner;
  if (typeof spinnerLook === 'string' && spinnerLook.trim() && document.documentElement
    && !document.documentElement.hasAttribute('data-sf-spinner')) {
    document.documentElement.setAttribute('data-sf-spinner', spinnerLook.trim().toLowerCase());
  }

  const applyInitialTheme = () => {
    if (window.SF_BOOT_CONFIG?.theme === false) return;
    const classes = ['theme-dark', 'theme-light'];
    const doc = document.documentElement;
    if (!doc) return;

    let themeCookie;
    try {
      themeCookie = document.cookie
        .split('; ')
        .find((c) => c.startsWith('sf-theme='));
    } catch {
      themeCookie = undefined;
    }
    let savedTheme = '';
    if (themeCookie) {
      try {
        savedTheme = decodeURIComponent(themeCookie.split('=')[1]);
      } catch {
        savedTheme = '';
      }
    }
    // The visitor's saved choice, else the site's default
    // (SF_BOOT_CONFIG.themeDefault, as the Loader's checkTheme reads it).
    const configured = window.SF_BOOT_CONFIG?.themeDefault;
    const preference = ['system', 'light', 'dark'].includes(savedTheme)
      ? savedTheme
      : ['light', 'dark', 'system'].includes(configured)
        ? configured
        : 'system';
    const isDark =
      preference === 'dark' ||
      (preference === 'system' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches);

    const targetClass = isDark ? classes[0] : classes[1];
    doc.classList.remove(...classes);
    doc.classList.add(targetClass);
  };

  applyInitialTheme();

  if (!window.sfPath) {
    window.sfPath = CDN_FALLBACK;
  }

  const ensureDirAttribute = () => {
    const root = document.documentElement;
    if (!root || root.getAttribute('dir')) return;
    const computedDir =
      window.getComputedStyle && root
        ? window.getComputedStyle(root).direction
        : '';
    root.setAttribute('dir', computedDir === 'rtl' ? 'rtl' : 'ltr');
  };

  ensureDirAttribute();

  // The page is never hidden (simai/ui-source#39): what the server printed
  // is the first paint. Only the undefined Smart elements that have nothing
  // to show until their code arrives are, each in its own box (pending-tags.js).
  // A page that ships its modules preloaded (SF_PRELOADED, Docara) defines
  // them at once and is left alone, as it was.
  const holdUndefinedUntilDefined = () => {
    if (pageHasPreloadedModules(window)) {
      return;
    }
    installPendingTags(window);
    holdUndefinedElements(window);
  };
  holdUndefinedUntilDefined();

  const mountPreloader = () => {
    const cfg = {
      enabled: true,
      background: getPreloaderBackground(),
      modifier: 'loader-default',
      tempStyles:
        'inset: 0;position: fixed;width: 100%;height: 100vh;opacity: 1;z-index: var(--sf-layer--window, 9000);background-color: var(--sf-color--surface-highest, var(--sf-surface-page, #fff));text-align: center;',
      color: getPreloaderColor(),
      width: DEFAULT_PRELOADER.width,
      height: DEFAULT_PRELOADER.height,
      content: '',
      delay: 300,
      ...(window.SF_BOOT_CONFIG?.preloader || {}),
    };

    if (cfg.enabled === false || document.querySelector('.sf-loader')) return;
    // Preloaded modules draw their elements before this runs: nothing is
    // left for a preloader to stand in for (input-choice audit 2026-11-11).
    if (pageHasPreloadedModules(window)) return;

    const svgContent = cfg.content || createPreloaderContent(cfg);
    let wrap = null;
    let preloaderWrap = null;
    let preloaderRun = false;
    let delayTimer = null;
    let stopWatch = null;

    // Gone in the same frame: display:none on the element itself, so no
    // transition or late sheet keeps it over the page (R216).
    const hide = () => {
      stopWatch?.();
      stopWatch = null;
      if (wrap) {
        wrap.classList.add('hidden');
        wrap.style.display = 'none';
      }
    };
    const stopAnimation = () => {
      if (preloaderWrap) {
        stopPreloaderMotion(preloaderWrap);
      }
    };

    const buildPreloader = () => {
      if (preloaderRun || document.querySelector('.sf-loader')) return;
      // A page with static markup or skeletons shows them, never the
      // preloader over them (§5.4), nor over Smart elements already drawn.
      // Read when the preloader would show, after its delay, when the
      // server's markup has been parsed.
      if (pageShowsContent(document) || pageHasPreloadedModules(window)) return;

      wrap = document.createElement('div');
      const inner = document.createElement('div');
      wrap.classList.add('sf-loader', cfg.modifier);
      wrap.setAttribute('data-sf-observer', 'ignore');
      wrap.setAttribute('style', cfg.tempStyles);
      if (cfg.background) {
        wrap.style.background = cfg.background;
      }
      inner.classList.add('sf-loader-block', 'sf-loader-boot');
      inner.setAttribute(
        'style',
        'display:flex; width: 100%;height: 100%;align-items: center;justify-content: center; transition: .2s all ease-in-out;',
      );
      inner.innerHTML = svgContent;

      wrap.append(inner);
      document.documentElement.append(wrap);
      preloaderWrap = inner;
      preloaderRun = true;

      window.SF_BOOT_CONFIG.preloader = {
        wrap: wrap,
        preloaderActive: true,
      };

      startPreloaderMotion(preloaderWrap, () => preloaderRun, cfg);

      // Up, it leaves at once when a component draws under it: never a
      // preloader over drawn content (R216, any site).
      stopWatch = watchForContent(() => {
        preloaderRun = false;
        stopAnimation();
        hide();
        if (window.SF_BOOT_CONFIG?.preloader) {
          window.SF_BOOT_CONFIG.preloader.preloaderActive = false;
        }
      });
    };

    const cancelBuild = () => {
      if (delayTimer) {
        clearTimeout(delayTimer);
        delayTimer = null;
        preloaderWrap && preloaderWrap.classList.add('hidden');
      }
    };

    window.addEventListener(
      'sf-loader-init',
      () => {
        if (!preloaderWrap?.classList?.contains('sf-loader-boot')) return;
        preloaderRun = false;
        stopAnimation();
      },
      { once: true },
    );

    window.addEventListener(
      'sf-loader-ready',
      () => {
        cancelBuild();
        preloaderRun = false;
        stopAnimation();
        hide();
      },
      { once: true },
    );

    if (cfg.delay > 0) {
      delayTimer = setTimeout(buildPreloader, cfg.delay);
    } else {
      buildPreloader();
    }

    // A preloader asked for at once, before the body was parsed, gives way
    // when the parsed page turns out to carry its own first paint.
    if (document.readyState === 'loading') {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          if (!pageShowsContent(document)) return;
          cancelBuild();
          preloaderRun = false;
          stopAnimation();
          hide();
        },
        { once: true },
      );
    }
  };

  mountPreloader();

  const hideShortCodes = (root) => {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const toReplace = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.nodeValue || !node.nodeValue.includes('[!')) continue;
      // Code shows its text as written (C258), as the Loader's own reader
      // does (SHORTCODE_SKIPPED): a line marker such as // [!code ++] in a
      // code block was hidden in a comment here, while the page was parsed,
      // so the highlighter never saw it and the line went unmarked.
      if (node.parentElement?.closest?.('pre, code, script, style')) continue;
      toReplace.push(node);
    }
    toReplace.forEach((textNode) => {
      const text = textNode.nodeValue;
      const regex =
        /\[!([a-zA-Z0-9_-]+)(?:\s+[^\](]+?)?](?:\([^)]*\))?(?:#[a-zA-Z0-9_-]+)?/g;
      let lastIndex = 0;
      const frag = document.createDocumentFragment();

      for (const match of text.matchAll(regex)) {
        const start = match.index ?? text.indexOf(match[0], lastIndex);
        const end = start + match[0].length;
        if (start > lastIndex) {
          frag.appendChild(
            document.createTextNode(text.slice(lastIndex, start)),
          );
        }
        const comment = document.createComment(PLACEHOLDER_MARK + match[0]);
        (window.SF_BOOT_SHORTCODES = window.SF_BOOT_SHORTCODES || []).push(
          comment,
        );
        frag.appendChild(comment);
        lastIndex = end;
      }
      if (lastIndex < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex)));
      }
      textNode.replaceWith(frag);
    });
  };

  const isObserverIgnored = (node) => {
    const host =
      node instanceof Element ? node : node?.parentElement || null;

    return Boolean(host?.closest?.('[data-sf-observer="ignore"]'));
  };

  const mo = new MutationObserver((muts) => {
    muts.forEach(
      (m) =>
        m.addedNodes &&
        m.addedNodes.forEach((n) => {
          if (isObserverIgnored(n)) return;
          if (n.nodeType === Node.TEXT_NODE || n instanceof Text) {
            if (n.nodeValue?.includes('[!')) hideShortCodes(n.parentNode);
          } else if (n instanceof HTMLElement) {
            hideShortCodes(n);
          }
        }),
    );
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener('sf-loader-init', () => mo.disconnect(), {
    once: true,
  });
})();

// Core's own chunks are evaluated in order -- the rules, then the system
// events, then the Loader, which reads the rules as it starts -- but nothing
// makes them wait for each other on the wire. They were fetched one after
// another, each after the previous had run: on a 10 Mbit/s line the Loader
// started 160 ms after Core's rules had arrived (2026-10-13). The browser is
// told about all three at once; each import then finds its file fetched.
const preloadCoreChunks = () => {
  const core = [...document.scripts]
    .find((script) => /\/core\/js\/core(?:\.min)?\.js(?:[?#]|$)/u.test(script.src));
  if (!core || typeof document.createElement !== 'function') return;
  for (const name of ['core-rules', 'core-system', 'core-loader']) {
    const href = core.src.replace(/core(\.min)?\.js(?=[?#]|$)/u, (match, min) => `${name}${min || ''}.js`);
    if (document.querySelector(`link[rel="preload"][href="${href}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'script';
    link.href = href;
    document.head.append(link);
  }
};

(async () => {
  preloadCoreChunks();
  await import(/* webpackChunkName: "core-rules" */ './rule.src');
  await import(
    /* webpackChunkName: "core-system" */ '../../component/sf-system/js/ready/_ready'
  );
  await import(
    /* webpackChunkName: "core-system" */ '../../component/sf-system/js/event/event'
  );
  await import(/* webpackChunkName: "core-loader" */ './loader');
})();
