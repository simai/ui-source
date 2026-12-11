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

export const listData = Object.freeze({
  start({element}) {
    if (!(element.items?.length)) element.loading = true;
  },
  draw({element}, view) {
    element.setItems(view.items.map(listItemOf), {hasMore: view.page.hasMore});
  },
  empty({element}) {
    element.loading = false;
  },
  failed({element}, kind) {
    if (kind === 'more') element.moreFailed();
    else if (element.loading) element.loading = false;
  },
  events: {
    'load-more'(ctx, detail) {
      if ((detail.direction ?? 'after') === 'after') ctx.more();
    },
  },
});
