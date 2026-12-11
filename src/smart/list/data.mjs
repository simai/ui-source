// sf-list over an sf.data source (migration plan step D3; core/js/data/
// follow.mjs): records become the list's items through its own set-items,
// Show more (load-more after) reads the next page of the same query and the
// list gets the whole list again with has-more. Pure: Node tests run it.

/** A row of sf-list from items.mjs's item. */
export function listItemOf(item) {
  const row = {id: item.id};
  if (item.label !== undefined) row.text = item.label;
  const supporting = item.description ?? item.caption;
  if (supporting !== undefined && supporting !== '') row.supporting = supporting;
  if (item.icon) row.icon = item.icon;
  if (item.src) row.avatar = {'image-url': item.src, text: item.label ?? ''};
  if (item.badge !== undefined && item.badge !== '') row.badge = {text: item.badge};
  return row;
}

// The failure state of a first read; an element without load-failed (an
// older one) only ends its loading.
function failedFirst(element, failure) {
  if (typeof element.loadFailed === 'function') element.loadFailed(failure);
  else if (element.loading) element.loading = false;
}

export const listData = Object.freeze({
  start({element}) {
    if (!(element.items?.length)) element.loading = true;
  },
  // A list a pager follows (data-sf-for) draws no more of its own: neither
  // Show more nor the end of the list asks for the next page.
  draw({element, paged}, view) {
    element.setItems(view.items.map(listItemOf), {hasMore: view.page.hasMore && !paged()});
  },
  // Nothing shown and the read failed: the failure state, «Повторить» when
  // the source is unavailable (never the empty state, which says there is
  // nothing).
  empty({element}, failure) {
    failedFirst(element, failure);
  },
  failed(ctx, kind) {
    const {element} = ctx;
    if (kind === 'more') element.moreFailed();
    else if (!ctx.shown()) failedFirst(element, ctx.failure());
    else if (element.loading) element.loading = false;
  },
  events: {
    'load-more'(ctx, detail) {
      if ((detail.direction ?? 'after') !== 'after') return;
      // Paged: the request ends without a read (the rows drawn again, with
      // no more of their own).
      if (ctx.paged()) ctx.redraw();
      else ctx.more();
    },
    retry(ctx) {
      ctx.retry();
    },
  },
});
