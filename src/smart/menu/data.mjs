// sf-menu over an sf.data source (migration plan step D3; core/js/data/
// follow.mjs): a menu is small, so it is read whole (every page); a record's
// `parent` nests it under that item. The link role is the item's href (the
// source keeps its own field, url or another: DESIGN.md "href versus url").
// While the menu is on its way it shows its loading line; a first read that
// fails with nothing shown is the menu's failure line (load-failed:
// «Повторить» when the source is unavailable, no access when forbidden, the
// host's sentence for any other refusal), never an empty menu; retry reads
// the whole menu again. Pure: Node tests run it.

import {nestByParent} from '../../core/js/data/follow.mjs';

/** A menu item from items.mjs's item (no children yet). */
export function menuItemOf(item) {
  const entry = {id: item.id, label: item.label ?? ''};
  if (item.href) entry.href = item.href;
  if (item.icon) entry.icon = item.icon;
  if (item.badge !== undefined && item.badge !== '') entry.badge = item.badge;
  return entry;
}

export {nestByParent};

// The failure state of a first read; an element without load-failed (an
// older one) only ends its loading.
function failedFirst(element, failure) {
  if (typeof element.loadFailed === 'function') element.loadFailed(failure);
  else if (element.loading) element.loading = false;
}

export const menuData = Object.freeze({
  start({element}) {
    // The menu is on its way: the loading line, not an empty menu.
    if (!(element.items?.length)) element.loading = true;
  },
  first(ctx) {
    return ctx.readAll({});
  },
  // Nothing shown and the read failed: the failure line.
  empty({element}, failure) {
    failedFirst(element, failure);
  },
  draw(ctx, view) {
    // Only a whole menu is drawn: the pages in between are not shown.
    if (ctx.binding.page?.has_more) return;
    ctx.drawn = true;
    ctx.element.items = nestByParent(view.items, menuItemOf);
  },
  // A page of the menu that did not come: what came is drawn; nothing came
  // and nothing is shown: the failure line.
  failed(ctx, kind) {
    if (ctx.drawn) return;
    const {items} = ctx.view();
    if (kind === 'more' && items.length) {
      ctx.drawn = true;
      ctx.element.items = nestByParent(items, menuItemOf);
    } else if (!(ctx.element.items?.length)) {
      failedFirst(ctx.element, ctx.failure());
    }
  },
  events: {
    // «Повторить» of the failure line: the whole menu is read again.
    retry(ctx) {
      menuData.first(ctx).catch(() => failedFirst(ctx.element, ctx.failure()));
    },
  },
});
