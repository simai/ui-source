// sf-tree over an sf.data source (migration plan step D3; core/js/data/
// follow.mjs; SPEC §9 tree): the roots are read with query.parent null; a
// node whose record says has_children is a lazy branch, and opening it reads
// its level with query.parent = its id through a binding of its own (the
// tree's level, read whole). A level that does not come shows the tree's
// error row; its retry reads it again. A source without the tree extension
// is read flat, nested by `parent` where records carry it. Pure: Node tests
// run it.

import {nestByParent} from '../../core/js/data/follow.mjs';

/** A tree entry from items.mjs's item (no children yet). */
export function treeItemOf(item) {
  const entry = {id: item.id, label: item.label ?? ''};
  if (item.href) entry.href = item.href;
  if (item.icon) entry.icon = item.icon;
  if (item.badge !== undefined && item.badge !== '') entry.note = item.badge;
  if (item.hasChildren) entry['has-children'] = true;
  if (item.revision !== undefined) entry.revision = item.revision;
  return entry;
}

const isTree = (binding) => (binding.describeEntry?.extensions ?? []).includes('tree');

/** The tree's items: the roots with every loaded level under its parent. */
export function treeItemsOf(roots, levels, errors) {
  const walk = (items, seen) => items.map((item) => {
    const entry = treeItemOf(item);
    if (seen.has(item.id)) return entry;
    const next = new Set(seen).add(item.id);
    const level = levels.get(item.id);
    if (level) entry.children = walk(level, next);
    else if (errors.has(item.id)) entry.error = true;
    return entry;
  });
  return walk(roots, new Set());
}

// The level under `id`: read whole through its own binding.
async function loadLevel(ctx, id) {
  const {binding, kit} = ctx;
  if (ctx.loading.has(id)) return;
  ctx.loading.add(id);
  ctx.errors.delete(id);
  let level = ctx.bindings.get(id);
  if (!level) {
    level = binding.client.bind({source: binding.source, query: {parent: id}});
    ctx.bindings.set(id, level);
  }
  try {
    await level.describe();
    const size = level.describeEntry?.max_page_size ?? binding.describeEntry?.max_page_size ?? 50;
    let result = await level.read({parent: id, page: {size}});
    for (let step = 0; step < 50 && result?.answer?.answer === 'applied' && level.page?.has_more; step += 1) result = await level.more();
    if (level.status === 'ready' || level.status === 'stale') {
      const roles = kit.rolesOf(level.schema ?? binding.schema, binding.view, ctx.element.getAttribute?.('data-sf-fields') ?? null);
      ctx.levels.set(id, level.records.map((record) => kit.itemOf(record, roles, level.schema ?? binding.schema)).filter(Boolean));
      if (result?.answer?.answer !== 'applied' && !level.records.length) ctx.errors.add(id);
    } else {
      ctx.errors.add(id);
    }
  } catch {
    ctx.errors.add(id);
  } finally {
    ctx.loading.delete(id);
  }
  treeData.redraw(ctx);
}

export const treeData = Object.freeze({
  start(ctx) {
    ctx.levels = new Map();
    ctx.errors = new Set();
    ctx.loading = new Set();
    ctx.bindings = new Map();
    ctx.roots = null;
  },
  async first(ctx) {
    await ctx.binding.describe();
    if (isTree(ctx.binding)) return ctx.readAll({parent: null});
    return ctx.readAll({});
  },
  draw(ctx, view) {
    if (ctx.binding.page?.has_more) return;
    ctx.roots = isTree(ctx.binding) ? view.items : null;
    if (!ctx.roots) {
      // Flat: nested by parent where records carry it.
      ctx.element.items = nestByParent(view.items, treeItemOf);
      return;
    }
    treeData.redraw(ctx);
  },
  redraw(ctx) {
    if (!ctx.roots) return;
    ctx.element.items = treeItemsOf(ctx.roots, ctx.levels, ctx.errors);
  },
  stop(ctx) {
    for (const level of ctx.bindings?.values() ?? []) level.close();
    ctx.bindings?.clear();
  },
  events: {
    toggle(ctx, detail) {
      if (!detail.open || !ctx.roots) return;
      const id = String(detail.id);
      if (ctx.levels.has(id) || ctx.loading.has(id)) return;
      const known = (items) => items.some((item) => item.id === id && item.hasChildren);
      if (known(ctx.roots) || [...ctx.levels.values()].some(known)) loadLevel(ctx, id);
    },
    retry(ctx, detail) {
      const id = String(detail.id);
      ctx.levels.delete(id);
      loadLevel(ctx, id);
    },
  },
});

export {loadLevel};
