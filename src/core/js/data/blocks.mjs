// The format path for composition data blocks (conflict 3 of the migration
// plan): a `resolveBinding` for SF.Composition.render / resolveData whose data
// comes through the shared data client (sf.data 1.0.0) instead of a host
// answer in the shape.
//
//   const resolve = createBlockResolver(client, {
//     source: (binding, {settings}) => ({source: settings.params?.source ?? binding.ref, query: {page: {size: settings.limit ?? 12}}}),
//   });
//   SF.Composition.render(document, {resolveBinding: resolve});
//   resolve.more(nodeId, target);   // Show more: the next cursor or offset page
//   resolve.stateOf(nodeId, target) // {status, stale, has_more, …}
//
// What it changes for a block, and what it does not:
//   - composition/data.mjs is not touched: existing content, its shapes and
//     their closed checks behave exactly as before;
//   - the wire is read by the client: answers are open (SPEC §11), so the
//     record's unknown members are dropped by the mapping (settings.mapping:
//     shape field -> record field), and the closed shape check runs on the
//     mapped output only;
//   - paging is the format's: cursor or offset with `has_more`; the shape
//     receives what it can name (`per_page`, `total` when known, `page` and
//     `pages` in offset mode with a total) and the continuation stays here
//     (`more`);
//   - a failed read (`unavailable`, transport failure) keeps the last mapped
//     data shown: the block draws it, and `stateOf` says `stale` with the
//     reason. The block's own state stays `ready` because BINDING_STATES has
//     no `stale` yet; adding it is migration step D6 (evidence, item D6-1).

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

// A typed value as the plain text a shape field takes (SPEC §7).
function textOf(value) {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    if ('amount' in value && 'currency' in value) return `${value.amount} ${value.currency}`;
    if ('label' in value) return String(value.label);
    if ('name' in value) return String(value.name);
  }
  return undefined;
}

// A record field as an image of the shapes (`{src, alt}`), from a `file` value or a url.
function imageOf(value) {
  if (!value) return undefined;
  if (typeof value === 'string') return {src: value};
  if (typeof value === 'object' && typeof value.url === 'string') return value.name ? {src: value.url, alt: String(value.name)} : {src: value.url};
  if (typeof value === 'object' && typeof value.src === 'string') return value.alt ? {src: value.src, alt: String(value.alt)} : {src: value.src};
  return undefined;
}

/** One record mapped onto the fields of a shape's item; unknown members never pass. */
export function mapRecord(record, fields, mapping = {}) {
  const out = {};
  for (const field of fields) {
    const from = mapping[field] ?? field;
    const value = from === 'id' ? record.id : record[from];
    const mapped = field === 'image' ? imageOf(value) : field === 'active' ? (typeof value === 'boolean' ? value : undefined) : textOf(value);
    if (mapped !== undefined && mapped !== '') out[field] = mapped;
  }
  return out;
}

/** The shape's fields for a list item (`items[]`) or the shape itself. */
function itemFields(shape) {
  const own = shape?.schema?.properties ?? {};
  const listed = shape?.list ? own[shape.list]?.items?.properties : null;
  return Object.keys(listed ?? own);
}

/** The data of a binding in a shape: items mapped, the page in the shape's words. */
export function shapeData(binding, shape, mapping = {}) {
  const fields = itemFields(shape);
  if (!shape?.list) return binding.records[0] ? mapRecord(binding.records[0], fields, mapping) : null;
  const data = {[shape.list]: binding.records.map((record) => mapRecord(record, fields, mapping))};
  const own = shape.schema?.properties ?? {};
  const page = binding.page ?? {};
  if (own.per_page && Number.isInteger(page.size)) data.per_page = page.size;
  if (own.total && Number.isInteger(page.total) && page.total_exact !== false) data.total = page.total;
  if (own.page && Number.isInteger(page.number)) data.page = page.number;
  if (own.pages && Number.isInteger(page.total) && Number.isInteger(page.size) && page.size > 0 && page.total_exact !== false) data.pages = Math.ceil(page.total / page.size);
  return data;
}

/**
 * A resolveBinding for composition whose data comes through `client`.
 * `source(binding, context)` names the sf.data source and the query of a
 * composition binding ({source, query, select?, locale?}); `shapes` is the
 * shape registry (SF.Composition's by default, passed by the caller).
 */
export function createBlockResolver(client, {source, shapes = null} = {}) {
  if (typeof source !== 'function') throw new TypeError('createBlockResolver: source(binding, context) is required');
  const held = new Map(); // `${node id}#${target}` -> {binding, shape, mapping, data}
  const keyOf = (nodeId, target) => `${nodeId}#${target}`;

  async function resolve(binding, context = {}) {
    const {node, shape: shapeName, settings = {}} = context;
    const named = source(binding, context);
    if (!named?.source) return undefined;
    const key = keyOf(node?.id ?? binding.ref, binding.target);
    let entry = held.get(key);
    const shape = (shapes instanceof Map ? shapes.get(shapeName) : shapes?.[shapeName]) ?? null;
    if (!entry || entry.binding.source !== named.source) {
      entry = {binding: client.bind({source: named.source, select: named.select ?? null, locale: named.locale ?? client.locale ?? null}), data: undefined};
      held.set(key, entry);
    }
    entry.shape = shape;
    entry.mapping = settings.mapping ?? named.mapping ?? {};
    await entry.binding.read(named.query ?? {});
    if (entry.binding.status === 'ready') entry.data = shapeData(entry.binding, shape, entry.mapping);
    // Stale or refused: the last confirmed data stays shown (consumer rule 5).
    if (entry.data !== undefined) return copy(entry.data);
    throw new Error(entry.binding.reason ?? 'unavailable');
  }

  /** Show more of a block: the next page appended, the mapped data returned. */
  resolve.more = async (nodeId, target) => {
    const entry = held.get(keyOf(nodeId, target));
    if (!entry) return undefined;
    await entry.binding.more();
    if (entry.binding.status === 'ready') entry.data = shapeData(entry.binding, entry.shape, entry.mapping);
    return copy(entry.data);
  };

  /** What a block's data is now: status, the stale mark, has_more. */
  resolve.stateOf = (nodeId, target) => {
    const entry = held.get(keyOf(nodeId, target));
    if (!entry) return null;
    const {binding} = entry;
    return {
      status: binding.status, stale: binding.stale, reason: binding.reason,
      has_more: Boolean(binding.page?.has_more), at: binding.cache?.at ?? null,
    };
  };

  resolve.close = () => {
    for (const entry of held.values()) entry.binding.close();
    held.clear();
  };
  return resolve;
}
