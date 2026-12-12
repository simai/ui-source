// sf-pagination over an sf.data source (migration plan step D3; core/js/
// data/follow.mjs): the page stream (SPEC §5.3) becomes the pagination's own
// attributes -- total, total-exact, count-known, has-next, page-size,
// current -- and its requests drive the binding:
//   - a page change in a numbered look (field, numbers, arrows) reads that
//     page with page.number when the source pages by offset;
//   - the cursor look reads the page after (page.after = next), «В начало»
//     the first page;
//   - Show more (appearance more) reads the next page of the same query,
//     appended, and current is the number of portions shown.
// The pagination draws no records: a page that shows them puts the records'
// element and the pagination on one binding with data-sf-for="<id>" on the
// pagination (paginationFollower below; follow.mjs followFor). Until its
// first page is drawn the pagination is loading and draws no pages (never
// «1 2» from its defaults); a first read that fails with nothing drawn is its
// load-failed, still no pages. A pager with its own source offers Retry on failure;
// a follower leaves the failure and Retry to the records' element. Pure: Node tests run it.

const NUMBERED = new Set(['field', 'numbers', 'arrows']);

/** The attributes the pagination takes from the page stream: name -> value, null to remove. */
export function paginationStateOf(page, {appearance = 'field', shown = 0, current = null} = {}) {
  const out = {};
  if (page.size) out['page-size'] = String(page.size);
  if (page.total !== null) {
    out.total = String(page.total);
    out['count-known'] = null;
    out['total-exact'] = page.totalExact ? null : 'false';
  } else {
    out.total = null;
    out['count-known'] = 'false';
    out['total-exact'] = null;
  }
  out['has-next'] = page.hasMore ? '' : null;
  if (appearance === 'more') {
    out.current = String(Math.max(1, Math.ceil(shown / (page.size || shown || 1))));
  } else if (page.number) {
    out.current = String(page.number);
  } else if (current) {
    out.current = String(current);
  }
  out['show-more-busy'] = null;
  return out;
}

const appearanceOf = (element) => element.appearance ?? element.getAttribute?.('appearance') ?? 'field';
const sizeOf = (element) => {
  const size = Number.parseInt(element.getAttribute?.('page-size') ?? '', 10);
  return Number.isFinite(size) && size > 0 ? size : null;
};
const offsetFor = (ctx) => NUMBERED.has(appearanceOf(ctx.element)) && (ctx.binding.describeEntry?.paging ?? []).includes('offset');

function pageQuery(ctx, page) {
  const query = ctx.binding.query ?? {};
  const out = {...query, page: {...(query.page ?? {})}};
  delete out.page.after;
  delete out.page.before;
  delete out.page.number;
  const size = ctx.pageSize ?? sizeOf(ctx.element) ?? ctx.binding.page?.size;
  if (size) out.page.size = size;
  Object.assign(out.page, page);
  if (!Object.keys(out.page).length) delete out.page;
  return out;
}

function apply(element, state) {
  for (const [name, value] of Object.entries(state)) {
    if (value === null) {
      if (element.hasAttribute(name)) element.removeAttribute(name);
    } else if (element.getAttribute(name) !== value) {
      element.setAttribute(name, value);
    }
  }
}

// No page drawn yet and the read failed: no pages, not busy; an element
// without load-failed (an older one) only ends its loading.
function failedFirst(element, failure) {
  if (typeof element.loadFailed === 'function') element.loadFailed(failure);
  else if (element.loading) element.loading = false;
}

// The binding has failed with nothing drawn (a follower that came after the
// failure): the failure, else the loading state until the first page.
function startState(ctx) {
  const {binding, element} = ctx;
  if (binding.status === 'refused' || binding.status === 'unavailable') failedFirst(element, ctx.failure());
  else if (binding.status !== 'ready') element.loading = true;
}

export const paginationData = Object.freeze({
  start(ctx) {
    ctx.cursorPage = 1;
    startState(ctx);
  },
  async first(ctx) {
    await ctx.binding.describe();
    if (offsetFor(ctx)) return ctx.readAt(pageQuery(ctx, {number: Math.max(1, Number(ctx.element.current) || 1)}));
    return ctx.read(pageQuery(ctx, {}));
  },
  draw(ctx, view) {
    if (ctx.pendingCursor) ctx.cursorPage = ctx.pendingCursor;
    ctx.pendingCursor = null;
    const appearance = appearanceOf(ctx.element);
    apply(ctx.element, paginationStateOf(view.page, {appearance, shown: view.items.length, current: ctx.cursorPage}));
    ctx.drawnPage = true;
    // The first page is drawn: its pages show (setting loading ends a
    // failure too).
    ctx.element.loading = false;
  },
  // Nothing drawn and the read failed: no pages, not busy.
  empty(ctx, failure) {
    if (!ctx.drawnPage) failedFirst(ctx.element, failure);
  },
  failed(ctx) {
    if (!ctx.drawnPage) {
      failedFirst(ctx.element, ctx.failure());
      return;
    }
    ctx.pendingCursor = null;
    // What is shown stays; the page the person asked for goes back to it.
    const shown = ctx.binding.page?.number ?? ctx.cursorPage;
    apply(ctx.element, {'show-more-busy': null, ...(appearanceOf(ctx.element) === 'more' ? {} : {current: String(shown || 1)})});
  },
  events: {
    retry(ctx) {
      ctx.readAt(ctx.binding.query);
    },
    change(ctx, detail) {
      const target = Number(detail.current);
      if (!Number.isFinite(target) || target < 1) return;
      if (offsetFor(ctx)) {
        ctx.readAt(pageQuery(ctx, {number: target}));
        return;
      }
      if (target === 1) {
        ctx.pendingCursor = 1;
        ctx.read(pageQuery(ctx, {}));
        return;
      }
      const next = ctx.binding.page?.next;
      if (target === ctx.cursorPage + 1 && next) {
        ctx.pendingCursor = target;
        ctx.readAt(pageQuery(ctx, {after: next}));
      } else {
        // A page a cursor cannot reach: the shown one stays.
        paginationData.failed(ctx);
      }
    },
    'load-more'(ctx) {
      ctx.element.setAttribute('show-more-busy', '');
      ctx.more();
    },
  },
});

/**
 * sf-pagination following another element's binding (data-sf-for): that
 * element reads the first page, the pagination does not; its page changes
 * read through the same binding. While it follows, the element is paged
 * (follow.mjs): its own continuation (Show more, the end of a list) does not
 * run, and its first read is lead(): the page-size the page wrote on the
 * pagination and, in a numbered look over a source that pages by offset,
 * the pagination's current page by number.
 *
 * The page's page-size always wins over the answer's. A page that came at
 * another size (the element read before the pagination followed it, or a new
 * query without a size), or without a number over an offset source, is read
 * again at the page's size -- by number over offset, the first page over a
 * cursor -- and the pagination draws nothing from it meanwhile, so the wrong
 * size is never written into page-size. A query that already asked for the
 * page's size and number is not read again (a source that caps the size
 * answers it once, not in a loop). Before the first page is drawn that read
 * is the pagination's current page (a page that opens on page 3); after it,
 * a page without a number is a new query (a search narrowed the list), read
 * from page 1 -- its number and total come with it.
 */
export const paginationFollower = Object.freeze({
  ...paginationData,
  start(ctx) {
    paginationData.start(ctx);
    ctx.pageSize = sizeOf(ctx.element);
  },
  first(ctx) {
    return ctx.binding.describe();
  },
  async lead(element, binding) {
    await binding.describe();
    const ctx = {element, binding, pageSize: sizeOf(element)};
    if (offsetFor(ctx)) return {at: true, query: pageQuery(ctx, {number: Math.max(1, Number(element.current) || 1)})};
    return {at: false, query: pageQuery(ctx, {})};
  },
  draw(ctx, view) {
    const asked = ctx.binding.query?.page ?? {};
    const want = ctx.pageSize;
    const sizeWrong = Boolean(want && view.page.size && view.page.size !== want && asked.size !== want);
    const offset = offsetFor(ctx);
    const numberMissing = offset && view.page.number === null && asked.number == null;
    if (sizeWrong || numberMissing) {
      if (offset) {
        ctx.readAt(pageQuery(ctx, {number: ctx.followed ? 1 : Math.max(1, Number(ctx.element.current) || 1)}));
      } else {
        ctx.pendingCursor = 1;
        ctx.read(pageQuery(ctx, {}));
      }
      return;
    }
    ctx.followed = true;
    paginationData.draw(ctx, want ? {...view, page: {...view.page, size: want}} : view);
  },
});
