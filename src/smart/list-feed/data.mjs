// sf-list-feed over an sf.data source (migration plan step D3; core/js/
// data/follow.mjs): the records in display order, the newest at the end; the
// earlier button (load-more before) reads the page before the first shown
// with page.before = prev and the feed prepends it (SPEC §5.9). has-more of
// the feed is "earlier history exists": the first page's prev, then the
// earlier answer's has_more. Pure: Node tests run it.

/** An entry of sf-list-feed from items.mjs's item. */
export function feedItemOf(item) {
  const entry = {id: item.id, text: item.label ?? item.description ?? ''};
  const author = item.caption;
  if (author) entry['author-name'] = author;
  if (item.revision !== undefined) entry.revision = item.revision;
  return entry;
}

/** Whether earlier history can be asked for. */
export function earlierOf(binding) {
  const older = binding.olderPage;
  if (older) return older.has_more === true && Boolean(older.prev);
  return Boolean(binding.page?.prev);
}

// The failure state of a first read; an element without load-failed (an
// older one) only ends its loading.
function failedFirst(element, failure) {
  if (typeof element.loadFailed === 'function') element.loadFailed(failure);
  else if (element.loading) element.loading = false;
}

export const feedData = Object.freeze({
  start(ctx) {
    ctx.entries = [];
    // The first page is on its way: the loading sign, not «no entries».
    if (!(ctx.element.items?.length)) ctx.element.loading = true;
  },
  draw(ctx, view) {
    const {element, binding} = ctx;
    const entries = view.items.map(feedItemOf);
    const ids = entries.map((entry) => entry.id);
    const before = ctx.entries ?? [];
    const hasMore = earlierOf(binding);
    // Earlier history: what was shown is the tail of what is shown now.
    const tail = ids.slice(ids.length - before.length);
    if (before.length && ids.length > before.length && tail.every((id, index) => id === before[index])) {
      element.prependItems(entries.slice(0, ids.length - before.length), {hasMore});
    } else {
      element.setItems(entries, {hasMore});
    }
    ctx.entries = ids;
  },
  // Nothing shown and the read failed: the failure state (see sf-list).
  empty({element}, failure) {
    failedFirst(element, failure);
  },
  failed(ctx, kind) {
    const {element} = ctx;
    if (kind === 'older') element.earlierFailed();
    else if (!ctx.shown()) failedFirst(element, ctx.failure());
  },
  events: {
    'load-more'(ctx, detail) {
      if (detail.direction === 'before') ctx.older();
    },
    retry(ctx) {
      ctx.retry();
    },
  },
});
