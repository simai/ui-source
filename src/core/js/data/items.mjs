// Page-fed lists (migration plan step D3, design control/standards/
// backend-data/migration/d3/DESIGN.md): which field of an sf.data record is
// the label, the link, the picture of a list row, a menu item, a tree node or
// a gallery tile. Pure, no DOM; part of the chunk core-data, reached as
// SF.Data.items and handed to a component's onDataConnected(binding,
// {signal, items}) by connect.mjs.
//
//   rolesOf(schema, view, override)  role -> field key
//   itemOf(record, roles, schema?)   one record as a row of any of the six
//   pageOf(page)                     the page stream as a list's paging state
//
// Roles come from the source's `view` (SPEC §5.5: every member other than
// `layout` is defined by the component that reads it): `view.columns[].role`
// names the field of a role, `view.title_field` is the title. With no view,
// the first `url` field is the link, the first `file` field the picture and
// the first `string` field the title. A page's override, data-sf-fields=
// "title:name link:url image:photo", wins per role. A role naming a field
// the schema does not have is left out (V11).

import {plainText} from './lists.mjs';

export const ROLES = Object.freeze(['title', 'link', 'image', 'caption', 'icon', 'badge', 'description']);

const own = (object, key) => Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
const fieldsOf = (schema) => (schema && typeof schema.fields === 'object' && schema.fields) || {};

/** The override as {role: field}: a string "role:field role:field" or an object. */
function overrideOf(override) {
  if (!override) return {};
  if (typeof override === 'object') return {...override};
  const out = {};
  for (const pair of String(override).trim().split(/[\s,;]+/u)) {
    const at = pair.indexOf(':');
    if (at <= 0) continue;
    out[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return out;
}

/**
 * The field key of each role: from the override, else the view, else the
 * fallback guess. A role with no field is absent.
 */
export function rolesOf(schema, view = null, override = null) {
  const fields = fieldsOf(schema);
  const known = (key) => typeof key === 'string' && own(fields, key) && !fields[key]?.deprecated;
  const roles = {};
  const given = overrideOf(override);
  for (const role of ROLES) if (known(given[role])) roles[role] = given[role];
  if (view && typeof view === 'object') {
    if (!roles.title && known(view.title_field)) roles.title = view.title_field;
    for (const column of Array.isArray(view.columns) ? view.columns : []) {
      const role = column?.role;
      if (ROLES.includes(role) && !roles[role] && known(column.field)) roles[role] = column.field;
    }
  }
  const first = (type) => Object.keys(fields).find((key) => fields[key]?.type === type && known(key));
  if (!roles.link && first('url')) roles.link = first('url');
  if (!roles.image && first('file')) roles.image = first('file');
  if (!roles.title && first('string')) roles.title = first('string');
  return roles;
}

// An address a consumer may use: http(s), mailto, tel, or a relative
// reference without a scheme that does not start with // (SPEC §7 url; the
// parsed scheme is checked, not a pattern).
export function safeUrl(value) {
  if (typeof value !== 'string' || !value || [...value].some((char) => char.charCodeAt(0) <= 0x20 || char === '\\')) return null;
  if (value.startsWith('//')) return null;
  let parsed;
  try { parsed = new globalThis.URL(value, 'https://relative.invalid/'); } catch { return null; }
  if (parsed.origin === 'https://relative.invalid' && !/^[a-z][a-z0-9+.-]*:/iu.test(value)) return value;
  return ['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol) ? value : null;
}

/** A value as the text a row shows, by its field type (SPEC §7); an unknown type is its JSON (§11). */
export function textOf(value, descriptor = null) {
  if (value === null || value === undefined) return '';
  switch (descriptor?.type) {
    case 'string': case 'text': case 'date': case 'datetime': case 'time': case 'decimal': case 'url':
      return typeof value === 'string' ? value : plainText(value);
    case 'integer': case 'number':
      return typeof value === 'number' ? String(value) : plainText(value);
    case 'boolean':
      return typeof value === 'boolean' ? String(value) : plainText(value);
    case 'enum': {
      const choice = (descriptor.enum ?? []).find((item) => item?.value === value);
      return choice?.label != null ? String(choice.label) : plainText(value);
    }
    case 'ref':
      return value && typeof value === 'object' && value.label != null ? String(value.label) : plainText(value);
    case 'money':
      return value && typeof value === 'object' && value.amount != null ? `${value.amount} ${value.currency ?? ''}`.trim() : plainText(value);
    case 'file':
      return value && typeof value === 'object' && value.name != null ? String(value.name) : plainText(value);
    default:
      return plainText(value);
  }
}

// A link or a picture address from a url or file value.
function addressOf(value, descriptor) {
  if (descriptor?.type === 'file' || (value && typeof value === 'object' && !Array.isArray(value))) return safeUrl(value?.url);
  return safeUrl(value);
}

/**
 * One record as {id, label, href, src, caption, icon, badge, description,
 * revision, hasChildren, parent}; a role with no field, and a member the
 * record does not carry, stay absent.
 */
export function itemOf(record, roles = {}, schema = null) {
  if (!record || typeof record !== 'object') return null;
  const fields = fieldsOf(schema);
  const item = {id: String(record.id)};
  const read = (role) => (roles[role] && own(record, roles[role]) ? record[roles[role]] : undefined);
  const textRole = (role, name) => {
    const value = read(role);
    if (value === undefined) return;
    item[name] = textOf(value, fields[roles[role]]);
  };
  textRole('title', 'label');
  const link = read('link');
  if (link !== undefined) {
    const href = addressOf(link, fields[roles.link]);
    if (href) item.href = href;
  }
  const image = read('image');
  if (image !== undefined) {
    const src = addressOf(image, fields[roles.image]);
    if (src) item.src = src;
  }
  textRole('caption', 'caption');
  textRole('icon', 'icon');
  textRole('badge', 'badge');
  textRole('description', 'description');
  if (own(record, 'revision')) item.revision = record.revision;
  if (own(record, 'has_children')) item.hasChildren = record.has_children === true;
  if (own(record, 'parent')) {
    const parent = record.parent;
    item.parent = parent === null || parent === undefined ? null
      : String(typeof parent === 'object' ? parent.id ?? '' : parent);
  }
  return item;
}

/** The page stream (SPEC §5.3) as {hasMore, total, totalExact, number, size}. */
export function pageOf(page) {
  const out = {hasMore: page?.has_more === true, total: null, totalExact: false, number: null, size: null};
  if (!page || typeof page !== 'object') return out;
  if (Number.isFinite(page.total)) {
    out.total = page.total;
    out.totalExact = page.total_exact !== false;
  }
  if (Number.isFinite(page.number)) out.number = page.number;
  if (Number.isFinite(page.size)) out.size = page.size;
  return out;
}

export const ITEMS = Object.freeze({rolesOf, itemOf, pageOf, textOf, safeUrl, ROLES});
