// sf-cards over an sf.data source (core/js/data/follow.mjs; sf.data 1.0 §5.5
// list roles): each record becomes a card through the element's own
// setItems, as a page's records do. The roles map onto the cards shape of
// composition-blocks.v1:
//
//   title -> title, link -> url, image -> image, description -> text,
//   badge -> badge, caption -> date
//
// and with no caption role, the first date or datetime field of the schema
// is the date; with no description role, the first text field is the text.
// Other roles come from data-sf-fields ("description:summary badge:tag") or
// the source's view columns, as for every page-fed list. While the first page is on its way the cards show their
// loading sign; a first read that fails with nothing shown is the cards'
// failure (load-failed: «Повторить» when the source is unavailable, no
// access when forbidden, the host's sentence for any other refusal), never
// the empty state; a ready answer with no records is the empty state.
// «Показать ещё» is sf-pagination appearance="more" with data-sf-for naming
// the cards (owner decision C167 (1)): it reads the next page of the same
// binding and the cards draw the records the binding holds, the new ones
// appended. Pure but for the element it is handed: Node tests run it.

const own = (object, key) => Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);

/** The first field of a schema of one of `types` (not deprecated), or null. */
function firstField(schema, types) {
  const fields = schema && typeof schema.fields === 'object' ? schema.fields : {};
  return Object.keys(fields).find((key) => types.includes(fields[key]?.type) && !fields[key]?.deprecated) ?? null;
}

/** The first date or datetime field of a schema, or null. */
export function dateFieldOf(schema) {
  return firstField(schema, ['date', 'datetime']);
}

/** The first text field of a schema, or null. */
export function textFieldOf(schema) {
  return firstField(schema, ['text']);
}

/** A record of the cards shape from items.mjs's item (and the record, for the date and the text). */
export function cardRecordOf(item, record = null, dateField = null, textField = null) {
  if (!item) return null;
  const card = {id: item.id};
  if (item.label !== undefined) card.title = item.label;
  if (item.href) card.url = item.href;
  if (item.src) card.image = {src: item.src, alt: ''};
  const text = item.description ?? (textField && record && own(record, textField) ? record[textField] : undefined);
  if (typeof text === 'string' && text) card.text = text;
  if (item.badge) card.badge = item.badge;
  const date = item.caption ?? (dateField && record && own(record, dateField) ? record[dateField] : undefined);
  if (typeof date === 'string' && date) card.date = date;
  return card;
}

// The failure state of a first read; an element without load-failed only
// ends its loading.
function failedFirst(element, failure) {
  if (typeof element.loadFailed === 'function') element.loadFailed(failure);
  else if (element.loading) element.loading = false;
}

export const cardsData = Object.freeze({
  start({element}) {
    // The first page is on its way: the loading sign, not «no records».
    if (!(element.cards?.length)) element.loading = true;
  },
  draw(ctx, view) {
    const {element, binding} = ctx;
    const dateField = view.roles?.caption ? null : dateFieldOf(binding.schema);
    const textField = view.roles?.description ? null : textFieldOf(binding.schema);
    const byId = new Map((binding.records ?? []).map((record) => [String(record.id), record]));
    const records = view.items.map((item) => cardRecordOf(item, byId.get(String(item.id)), dateField, textField)).filter(Boolean);
    element.setItems(records);
  },
  // Nothing shown and the read failed: the failure state.
  empty({element}, failure) {
    failedFirst(element, failure);
  },
  failed(ctx) {
    if (!ctx.shown()) failedFirst(ctx.element, ctx.failure());
  },
  events: {
    // «Повторить» of the failure state: the same query once more.
    retry(ctx) {
      ctx.retry();
    },
  },
});
