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
// pagination (paginationFollower below; follow.mjs followFor). Pure: Node
// tests run it.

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

export const paginationData = Object.freeze({
  start(ctx) {
    ctx.cursorPage = 1;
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
  },
  failed(ctx) {
    ctx.pendingCursor = null;
    // What is shown stays; the page the person asked for goes back to it.
    const shown = ctx.binding.page?.number ?? ctx.cursorPage;
    apply(ctx.element, {'show-more-busy': null, ...(appearanceOf(ctx.element) === 'more' ? {} : {current: String(shown || 1)})});
  },
  events: {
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
 * read through the same binding. A numbered look over a source that pages by
 * offset needs the page number and the total: when the first page came
 * without them, page 1 is read once by number.
 */
export const paginationFollower = Object.freeze({
  ...paginationData,
  // The page size the page wrote on the pagination: the first page the
  // other element read draws its own size into the attribute.
  start(ctx) {
    paginationData.start(ctx);
    ctx.pageSize = sizeOf(ctx.element);
  },
  first(ctx) {
    return ctx.binding.describe();
  },
  draw(ctx, view) {
    paginationData.draw(ctx, view);
    if (!ctx.numbered && view.page.number === null && offsetFor(ctx)) {
      ctx.numbered = true;
      ctx.readAt(pageQuery(ctx, {number: Math.max(1, Number(ctx.element.current) || 1)}));
    }
  },
});
