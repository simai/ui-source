// Region navigation (simai.interface-fragment 1.0.0, region-navigation and
// full-load-fallback; Larena handoff 2026-10-15). A link inside the shell
// changes one region of the page instead of the page: the shell (a menu, a
// profile) stays, and only the content is asked for, swapped and announced.
//
// The product names its own contract when it turns this on; nothing here is a
// product's name:
//
//   SF.RegionNavigation.enable({
//     region: 'content',                       // the region asked for
//     root: '#larena-admin-content',           // where it stands on the page
//     header: 'X-Larena-Region',               // the request header that asks for it
//     revisionMeta: 'larena-shell-revision',   // <meta name> holding the shell's revision
//     scope: '/admin',                         // only addresses under this path
//   });
//
// The answer the host gives is JSON: {region, html, title, assets: [{key,
// href, kind: 'css' | 'javascript'}], shell_revision, url}. Anything else --
// another status, a redirect, HTML, another region, a shell revision that is
// not the page's own, a failure -- and the page is loaded in full instead. A
// half-swapped page is never left on screen.
//
// What is kept true: Back and Forward work and bring the scroll back -- the
// scroll of the box that scrolls the region (the root's own, or its nearest
// scrolling ancestor, as an admin shell's work area), the document's only when
// no box does (foundation-sticky-and-scroll.md, rule 4); focus
// goes to the new heading; an asset already on the page is not asked for
// again, whether it came in `assets` or as a <link>/<script src> in the html;
// the elements that leave are disconnected, so their routes and listeners go
// with them.
//
// History entries carry the runtime's own marker (simai.interface-fragment
// 1.1.0, history-markers): this one takes only entries marked sfRegion, block
// refresh marks its own sfFragment, and a product's own entries carry the
// product's marker and are left alone. A link inside a refreshable block that
// changes only the block's keys, and a Back or Forward that block refresh has
// taken (it changed only block keys), are not this navigator's.
//
// Parts of the page that stand outside the region (slotHost, opt-in). A frame
// may keep a part of every page -- its head -- outside the region root, as a
// child of the frame element named by a slot. The product names that element,
// and marks each such part of its page, in the full page and in the region
// html alike:
//
//   SF.RegionNavigation.enable({..., slotHost: '#admin-shell'});
//   <page-head slot="head" data-sf-region-slot>...</page-head>
//
// A marked top-level element of the region html is not put into the root: it
// is appended to the slot host, whose own code places it. Before that, every
// marked element inside the slot host and outside the root is removed, so a
// page without a head does not keep the head of the page before it. Only the
// mark decides: a part of the frame that is not a page's own -- a menu, a bar --
// carries no mark and is never touched, whatever slot it names. Without
// slotHost nothing of this happens and a marked element is content like any
// other.

// The device's reduced motion or the site's «остановить движение» (C196).
import {reducedMotion} from './motion.js';
// One asset registry and one skeleton delay with block refresh (assets-once).
import {SKELETON_DELAY_MS, loadAsset, noteAssets, parseMarkup} from './page-assets.js';
// The box that scrolls a node (null for the document).
import {scrollerOf} from './reading-position.js';

const TIMEOUT_MS = 15000;
// The mark of a part of the page that stands in the slot host, not the root.
export const REGION_SLOT = 'data-sf-region-slot';

let config = null;
let controller = null;
let sequence = 0;

const absolute = (href) => {
  try {
    return new URL(href, globalThis.location.href).href;
  } catch {
    return null;
  }
};

function rootElement() {
  if (!config) return null;
  return typeof config.root === 'string' ? globalThis.document.querySelector(config.root) : config.root;
}

// The box that scrolls the region: the root itself when it scrolls, else its
// nearest scrolling ancestor; null when the document scrolls it.
function regionScroller() {
  const root = rootElement();
  if (!root) return null;
  const view = root.ownerDocument?.defaultView;
  if (view && /^(auto|scroll|overlay)$/u.test(view.getComputedStyle(root).overflowY)) return root;
  return scrollerOf(root);
}

// The region's scroll now: what an entry keeps for Back (block refresh asks
// it too, through SF.RegionNavigation.scrollPosition()).
export function scrollPosition() {
  const box = regionScroller();
  return box ? box.scrollTop : (globalThis.scrollY ?? 0);
}

function scrollRegionTo(top) {
  const box = regionScroller();
  if (box) box.scrollTop = top;
  else globalThis.scrollTo(0, top);
}

function slotHostElement() {
  if (!config?.slotHost) return null;
  return typeof config.slotHost === 'string' ? globalThis.document.querySelector(config.slotHost) : config.slotHost;
}

// The marked top-level elements of the parsed region html: the parts that go
// to the slot host. An element that names no slot is content.
export function regionSlotNodes(content) {
  return [...(content?.children ?? [])].filter((node) => node.hasAttribute(REGION_SLOT) && node.hasAttribute('slot'));
}

// The parts of the page before leave the slot host and those of the new page
// come: the marked elements inside the host and outside the root are removed
// (the host may have moved them deeper into itself), then the new ones are
// appended to the host as its children. Nothing unmarked is touched.
export function placeRegionSlots(host, root, nodes) {
  for (const old of host.querySelectorAll(`[${REGION_SLOT}]`)) {
    if (old !== root && !root.contains(old) && !nodes.includes(old)) old.remove();
  }
  if (nodes.length) host.append(...nodes);
}

// Whether focus is on the heading afterwards: a heading its component still
// holds out of view (its sheets are not applied yet) takes no focus.
function focusHeading(heading) {
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus({preventScroll: true});
  return globalThis.document.activeElement === heading;
}

// The custom elements of the moved parts, the parts themselves among them:
// what may still draw a heading after the swap.
export function undrawnParts(nodes) {
  return nodes.flatMap((node) => [node, ...node.querySelectorAll('*')]).filter((node) => node.localName.includes('-'));
}

// Resolves when a moved custom element has drawn: once it is defined
// (customElements.whenDefined, its code may arrive after the swap), then
// through what the element itself offers -- the Smart base's whenRendered(),
// which resolves on the element's own first sf-after-render (never on that of
// a Smart element inside it: a head whose sheet is still on the way has its
// h1 in the document and out of view), or another library's updateComplete
// promise. An element that offers neither has drawn in its connectedCallback,
// which has run by then.
export async function drawnPart(element) {
  const registry = globalThis.customElements;
  if (registry && !registry.get(element.localName)) await registry.whenDefined(element.localName);
  if (typeof element.whenRendered === 'function') await element.whenRendered();
  else if (typeof element.updateComplete?.then === 'function') await element.updateComplete;
}

function shellRevision() {
  return globalThis.document.querySelector(`meta[name="${config.revisionMeta}"]`)?.getAttribute('content') ?? null;
}

// A link this navigator may take: a plain left click on an address of this
// site, under the scope, not a download, not another window, not a jump on
// the same page, and not marked for a full load.
function takenLink(event) {
  if (!config || event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.composedPath().find((node) => node instanceof globalThis.Element && node.matches('a[href]'));
  if (!link) return null;
  if (link.closest('[data-full-load]') || link.hasAttribute('download')) return null;
  const target = link.getAttribute('target');
  if (target && target !== '_self') return null;
  const url = new URL(link.href, globalThis.location.href);
  const here = new URL(globalThis.location.href);
  if (url.origin !== here.origin) return null;
  if (!url.pathname.startsWith(config.scope)) return null;
  if (url.hash && url.pathname === here.pathname && url.search === here.search) return null;
  return url.href;
}

function onClick(event) {
  const url = takenLink(event);
  if (!url) return;
  event.preventDefault();
  navigate(url);
}

function onPopState(event) {
  const state = event.state;
  // Block refresh's Back (only block keys changed), or one leaving an entry the
  // Framework did not write: not this navigator's. Asked through the shared
  // global, so the order of the two listeners does not matter.
  if (!config || !state?.sfRegion || event.sfFragment === true || globalThis.SF?.FragmentRefresh?.claimsPop?.(state)) return;
  navigate(globalThis.location.href, {history: 'none', scroll: state.scroll ?? 0});
}

// The scroll of the entry being left, so Back brings it back.
function rememberScroll() {
  const state = globalThis.history.state ?? {};
  globalThis.history.replaceState({...state, sfRegion: true, scroll: scrollPosition()}, '');
}

function fullLoad(url, reason) {
  globalThis.document.dispatchEvent(new CustomEvent('sf-region-fallback', {detail: {url, reason}}));
  if (config?.onFullLoad) {
    config.onFullLoad(url, reason);
    return;
  }
  if (url === globalThis.location.href) globalThis.location.reload();
  else globalThis.location.assign(url);
}

function validAnswer(answer, revision) {
  return answer && typeof answer === 'object'
    && answer.region === config.region
    && typeof answer.html === 'string'
    && typeof answer.shell_revision === 'string'
    && answer.shell_revision === revision
    && (answer.assets === undefined || Array.isArray(answer.assets));
}

export async function navigate(url, {history = 'push', scroll = 0} = {}) {
  if (!config) {
    globalThis.location.assign(url);
    return false;
  }
  const root = rootElement();
  const revision = shellRevision();
  if (!root || !revision) {
    fullLoad(url, 'no-region');
    return false;
  }
  const allowed = globalThis.document.dispatchEvent(new CustomEvent('sf-region-navigate', {
    cancelable: true, detail: {url, region: config.region},
  }));
  if (!allowed) return false;
  controller?.abort();
  controller = new AbortController();
  const mine = ++sequence;
  const skeleton = setTimeout(() => {
    if (mine !== sequence) return;
    root.setAttribute('aria-busy', 'true');
    root.setAttribute('data-sf-region-loading', '');
  }, SKELETON_DELAY_MS);
  const timeout = setTimeout(() => controller?.abort(), TIMEOUT_MS);
  let answer;
  try {
    const response = await globalThis.fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      headers: {[config.header]: config.region, Accept: 'application/json'},
      signal: controller.signal,
    });
    if (response.redirected || response.status !== 200 || !/application\/json/u.test(response.headers.get('content-type') ?? '')) {
      throw new Error(`region answer ${response.status}${response.redirected ? ' redirected' : ''}`);
    }
    answer = await response.json();
    if (!validAnswer(answer, revision)) throw new Error(answer?.shell_revision !== revision ? 'shell-revision' : 'region-answer');
  } catch (error) {
    clearTimeout(skeleton);
    clearTimeout(timeout);
    if (mine !== sequence) return false;
    root.removeAttribute('aria-busy');
    root.removeAttribute('data-sf-region-loading');
    if (error?.name === 'AbortError' && controller?.signal.aborted && mine === sequence) {
      fullLoad(url, 'timeout');
      return false;
    }
    fullLoad(url, String(error?.message ?? error));
    return false;
  }
  clearTimeout(timeout);
  if (mine !== sequence) return false;
  const address = typeof answer.url === 'string' && absolute(answer.url)?.startsWith(globalThis.location.origin)
    ? absolute(answer.url)
    : url;
  const parsed = parseMarkup(answer.html);
  const assets = [...(answer.assets ?? []), ...parsed.assets];
  noteAssets(assets);
  // Stylesheets before the swap, so the new content never shows unstyled;
  // scripts after, so the elements they define upgrade in place.
  await Promise.all(assets.filter((asset) => asset.kind === 'css').map(loadAsset));
  if (mine !== sequence) return false;
  if (history === 'push') {
    rememberScroll();
    globalThis.history.pushState({sfRegion: true, scroll: 0}, '', address);
  } else if (history === 'replace') {
    globalThis.history.replaceState({sfRegion: true, scroll: 0}, '', address);
  }
  const slotHost = slotHostElement();
  const slotted = slotHost ? regionSlotNodes(parsed.content) : [];
  const swap = () => {
    clearTimeout(skeleton);
    // The page's parts outside the region first: appending them takes them
    // out of the parsed content, so the root gets only what is its own.
    if (slotHost) placeRegionSlots(slotHost, root, slotted);
    // Replacing the children disconnects the elements that leave: each one
    // releases its routes, listeners and timers in its own disconnect.
    root.replaceChildren(parsed.content);
    root.removeAttribute('aria-busy');
    root.removeAttribute('data-sf-region-loading');
    if (typeof answer.title === 'string' && answer.title) globalThis.document.title = answer.title;
  };
  const transition = typeof globalThis.document.startViewTransition === 'function'
    && !reducedMotion()
    ? globalThis.document.startViewTransition(swap)
    : null;
  if (transition) await transition.updateCallbackDone.catch(() => {});
  else swap();
  for (const asset of assets.filter((entry) => entry.kind === 'javascript')) await loadAsset(asset);
  scrollRegionTo(history === 'none' ? scroll : 0);
  // The heading of the new page: in a part moved to the slot host (a page
  // head) before the root. A moved part that has not drawn its heading yet is
  // waited for (drawnPart above), never with a timer: without a view
  // transition the swap is synchronous and a Smart component draws a
  // microtask later, and a part whose code is not on the page yet draws when
  // it is defined. Focus then moves to the part's heading, while this
  // navigation is still the last one and the person has not moved focus:
  // focus that stayed where the swap left it, or fell to the body because the
  // element holding it was redrawn (a menu marking its new current link), is
  // not a person's move.
  const headingIn = (nodes) => nodes.map((node) => (node.matches('h1') ? node : node.querySelector('h1'))).find(Boolean) ?? null;
  const slotHeading = headingIn(slotted);
  const heading = slotHeading ?? root.querySelector('h1');
  if (heading) focusHeading(heading);
  if (!slotHeading && slotted.length) {
    const held = globalThis.document.activeElement;
    let moved = false;
    const late = () => {
      const active = globalThis.document.activeElement;
      if (moved || mine !== sequence || (active !== held && active && active !== globalThis.document.body)) return;
      const drawn = headingIn(slotted);
      if (!drawn) return;
      // A focus() that did not land is not a move: the next part to draw
      // tries again.
      moved = focusHeading(drawn);
    };
    for (const part of undrawnParts(slotted)) drawnPart(part).then(late, () => {});
  }
  globalThis.document.dispatchEvent(new CustomEvent('sf-region-load', {
    detail: {url: address, region: config.region, title: globalThis.document.title},
  }));
  return true;
}

export function enable(options = {}) {
  const next = {
    region: options.region ?? 'content',
    root: options.root,
    header: options.header,
    revisionMeta: options.revisionMeta,
    scope: options.scope ?? '/',
    slotHost: options.slotHost ?? null,
    onFullLoad: typeof options.onFullLoad === 'function' ? options.onFullLoad : null,
  };
  if (!next.root || !next.header || !next.revisionMeta) throw new TypeError('region navigation needs root, header and revisionMeta');
  if (config) disable();
  config = next;
  globalThis.document.addEventListener('click', onClick);
  globalThis.addEventListener('popstate', onPopState);
  if ('scrollRestoration' in globalThis.history) globalThis.history.scrollRestoration = 'manual';
  // The entry the page opened on takes part in Back like any other.
  const state = globalThis.history.state ?? {};
  globalThis.history.replaceState({...state, sfRegion: true, scroll: state.scroll ?? scrollPosition()}, '');
  return true;
}

export function disable() {
  if (!config) return;
  globalThis.document.removeEventListener('click', onClick);
  globalThis.removeEventListener('popstate', onPopState);
  controller?.abort();
  config = null;
}

if (typeof window !== 'undefined') {
  window.SF = window.SF || {};
  window.SF.RegionNavigation = Object.freeze({
    enable,
    disable,
    navigate,
    scrollPosition,
    get enabled() {
      return Boolean(config);
    },
  });
}
