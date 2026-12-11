// sf-menu over an sf.data source (migration plan step D3; core/js/data/
// follow.mjs): a menu is small, so it is read whole (every page); a record's
// `parent` nests it under that item. The link role is the item's href (the
// source keeps its own field, url or another: DESIGN.md "href versus url").
// Pure: Node tests run it.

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

export const menuData = Object.freeze({
  first(ctx) {
    return ctx.readAll({});
  },
  draw(ctx, view) {
    // Only a whole menu is drawn: the pages in between are not shown.
    if (ctx.binding.page?.has_more) return;
    ctx.element.items = nestByParent(view.items, menuItemOf);
  },
  // A page of the menu that did not come: what came is drawn.
  failed(ctx, kind) {
    if (kind !== 'more') return;
    const {items} = ctx.view();
    if (items.length) ctx.element.items = nestByParent(items, menuItemOf);
  },
});
