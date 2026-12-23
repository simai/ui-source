import { BUILTIN_EDITOR_MANIFESTS, BUILTIN_PORT_MANIFESTS, BUILTIN_TYPE_MANIFESTS, CONTENT_ITEM_PARENTS, contentTableSpans } from './builtins.mjs';
import ELEMENT_WORDS from '../lang/composition/index.mjs';
import { localeText } from '../page-language.js';
// The editor words are not part of core (localization study LC-1): the
// runtime reads the installed words, SF.Composition.loadEditorWords() fetches
// them. EDITOR_FIELD_WORDS here reads the installed words and starts loading
// them on first read; the words module itself is editor-words.mjs.
import { EDITOR_FIELD_WORDS_LIVE, EDITOR_WORDS_OWNER, editorFieldMessages as runtimeFieldMessages, loadEditorWords } from './editor-words-runtime.mjs';
import { sanitizeRichText } from './html-subset.mjs';
import { fileIcon, fileNameFromAddress, fileSizeUnits, formatFileSize } from './file-size.mjs';
import { canonical, isPlainObject, stableStringify } from './canonical.mjs';
import { withPointers } from './tree.mjs';
import { isSchema, schemaFields } from './schema-name.mjs';
import { projectDocumentEditorFields, projectEditorFields, validateEditorManifest } from './editor.mjs';
import {
  BUILTIN_FIELD_KINDS,
  applyFieldValue,
  parseFieldSubmission,
  renderFieldFallback,
  resolveFieldKind,
  validateFieldKinds,
  validateFieldValue,
} from './fields.mjs';
import { Recipe, parseRecipeJson, recipeDigest, recipeNodeId, resolveRecipe } from './recipe.mjs';
import { REGION_ELEMENTS, describeRegions, validateRegionRules } from './regions.mjs';
import { INLINE_MARKS, inlineComponentView, inlineLength, inlineText, isFieldFilled, isInlineField, marksIn, normalizeInline, replaceRange, setLink, sliceInline, toggleMark } from './inline-model.mjs';
import { readInlineDom, renderInlineDom, textOffset } from './inline-dom.mjs';
import {
  CONVERSION_LOSSES, IN_PLACE_FIELD_KINDS, MARK_ATTRIBUTES, QUICK_MAX, QUICK_MIN, checkFieldValue, checkMarks as readMarks, emptyFieldValue,
  emptyItem, inPlaceKind, markWriter, placeProblems, readMarkup, readTableColumns, textOf, validatePlaces, withNodeAttribute,
  ITEM_ACTIONS, ITEM_AXES, slotItems, typeRun, validateItemDeclarations, validateItemFields,
} from './block-standard.mjs';
import {
  ENDPOINT_EXTENSION,
  VALUE_TYPES,
  checkPortValue,
  createPortRegistry,
  defineCompositionScope,
  endpointName,
  resolveRoutes,
  routesAttribute,
} from './routing.mjs';
import { FRAGMENT_DESCRIPTOR_SCHEMA, checkFragmentDescriptor, defineFragmentBoundary, definePageHost, publishEffects } from './fragments.mjs';
import {
  MODIFIERS_EXTENSION,
  UTILITY_BREAKPOINTS,
  checkModifiers,
  checkResponsiveProps,
  isBreakpointValue,
  isResponsive,
  modifierNotices,
  ownModifiers,
  utilityClassSpace,
  utilityClasses,
  utilityPartClasses,
  validateUtilityDeclarations,
  withPartClasses,
  valueSchema,
  valuesByBreakpoint,
  withClasses,
} from './utilities.mjs';
import {
  BUILTIN_CATALOGUE,
  BUILTIN_CATALOGUE_ALSO_IN,
  BUILTIN_CATALOGUE_ICONS,
  BUILTIN_CATALOGUE_KEYWORDS,
  CATALOGUE_GROUPS,
  CATALOGUE_GROUP_ALIASES,
  CATALOGUE_GROUP_TABLE,
  CATALOGUE_TABS,
  catalogue,
  catalogueEntry,
  catalogueGroup,
  entryGroups,
  instantiateVariant,
  slotAccepts,
  slotPlaces,
  validateCatalogueFields,
} from './catalogue.mjs';
import { PRINTED_ELEMENTS, checkPrintedElements as checkPrintedElementsWith, elementInputs, printElement as printElementWith } from './elements.mjs';
import {
  PARAMETER_SETS,
  PARAMETER_SET_NAMES,
  effectiveProps,
  expandParameterSets,
  parameterSetFields,
  parameterSetParts,
  validateParameterDefaults,
  validateParameterSets,
  withParameterSetFields,
} from './parameter-sets.mjs';
import {
  COMPOSED_EXTENSION,
  MAX_COMPOSED_DEPTH,
  composedEditorManifest as composedEditorManifestWith,
  composedInstance,
  composedPart,
  composedTextPaths,
  defineComposedType as defineComposed,
  expandComposed,
  isComposed,
  textFields,
  upgradeComposed as upgradeComposedWith,
  validateComposedInstance,
} from './composed.mjs';
import {
  BINDING_STATES,
  DATA_EXTENSION,
  DATA_SHAPES,
  RUNTIME_OWNER,
  SOURCE_PORT,
  bindingSettings,
  checkSourceAnswer as checkSourceAnswerWith,
  createShapeRegistry,
  demoData,
  resolveData,
  takesData,
  validateDataDeclarations,
  validateDataRules,
} from './data.mjs';

const DOCUMENT_SCHEMA = 'simai.composition.document.v1';

// The editor surfaces (sf-editor-overlay, sf-sortable, sf-editor-inline)
// are Smart components loaded on demand, so pages that only render stay small.
// startInlineEdit keeps its Core name and delegates to the loaded editor.
function startInlineEdit(element, options) {
  const editor = globalThis.SF?.InlineEditor;
  if (typeof editor?.startInlineEdit !== 'function') throw new TypeError('inline_editor_not_loaded');
  return editor.startInlineEdit(element, options);
}
const PROFILES = new Set(['ui-layout', 'structured-content']);
const DOCUMENT_FIELDS = new Set(['schema', 'schema_version', 'id', 'profile', 'locale', 'root', 'extensions']);
const NODE_FIELDS = new Set(['id', 'type', 'data', 'props', 'slots', 'presentation', 'bindings', 'extensions']);
const PRESENTATION_FIELDS = new Set(['view', 'preset', 'modifiers']);
const BINDING_FIELDS = new Set(['owner', 'ref', 'target', 'revision']);
const FORBIDDEN_KEYS = new Set([
  'html', 'innerhtml', 'script', 'javascript', 'php', 'eval', 'function',
  'expression', 'query', 'sql', 'graphql', 'class', 'classname', 'rootclass',
  'cssclass', 'style', 'secret', 'password', 'token', 'cookie', 'authorization', 'request',
]);
const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);
// A media reference (simai.document-port: an opaque media:<id> string until the
// media edition): a picture's src or a file's href a host keeps itself. It is
// no address: render asks the host for one (context.media) and draws a
// placeholder without it; it never refuses the page.
const MEDIA_REFERENCE = /^media:[^\s<>"'`\\]{1,2042}$/u;
export function isMediaReference(value) {
  return typeof value === 'string' && MEDIA_REFERENCE.test(value);
}
const DEFAULT_LIMITS = Object.freeze({
  maxDocumentBytes: 1024 * 1024,
  maxDepth: 32,
  maxNodes: 2000,
  maxChildrenPerSlot: 500,
});

function diagnostic(code, path, message, details = {}) {
  return { code, path, message, ...details };
}

async function sha256(value) {
  if (!globalThis.crypto?.subtle) throw new Error('composition_crypto_unavailable');
  const bytes = new globalThis.TextEncoder().encode(value);
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function pushUnknownFields(value, allowed, path, diagnostics) {
  if (!isPlainObject(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) diagnostics.push(diagnostic('unknown_field', `${path}.${key}`, `Unknown field ${key}`));
  }
}

function scanForbiddenKeys(value, path, diagnostics) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => scanForbiddenKeys(entry, `${path}[${index}]`, diagnostics));
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    const normalized = key.toLowerCase().replaceAll('-', '');
    if (FORBIDDEN_KEYS.has(normalized)) {
      diagnostics.push(diagnostic('executable_or_secret_field_forbidden', `${path}.${key}`, `Field ${key} is not portable composition data`));
    }
    scanForbiddenKeys(entry, `${path}.${key}`, diagnostics);
  }
}

function validateExtensions(value, path, diagnostics, supported = new Set()) {
  if (!isPlainObject(value)) {
    diagnostics.push(diagnostic('extensions_invalid', path, 'Extensions must be an object'));
    return;
  }
  for (const key of Object.keys(value)) {
    if (!/^[a-z][a-z0-9.-]*:[a-z][a-z0-9._-]*$/u.test(key)) {
      diagnostics.push(diagnostic('extension_name_invalid', `${path}.${key}`, 'Extension keys must be namespaced'));
    }
    if (isPlainObject(value[key]) && value[key].required === true && !supported.has(key)) {
      diagnostics.push(diagnostic('extension_required_unknown', `${path}.${key}`, `Required extension ${key} is not supported`));
    }
  }
}

// Superseded extensions (contract edition 1.2, extension
// superseded_extensions of the standard): still valid and kept, never a
// refusal; validate gives the notice extension_superseded, so a producer
// moves to what replaces it before the sunset.
const SUPERSEDED_EXTENSIONS = Object.freeze({
  'mirai:fields': Object.freeze({ by: 'the inline form field (inline model 1.4.0)', sunset: '2027-03-31' }),
});
function supersededExtensions(extensions, path, notices) {
  if (!isPlainObject(extensions)) return;
  for (const key of Object.keys(extensions)) {
    const entry = Object.hasOwn(SUPERSEDED_EXTENSIONS, key) ? SUPERSEDED_EXTENSIONS[key] : null;
    if (entry) notices.push(diagnostic('extension_superseded', `${path}.${key}`, `${key} is superseded by ${entry.by}; producers stop writing it by ${entry.sunset}`, { by: entry.by, sunset: entry.sunset }));
  }
}

function validateJsonSchema(value, schema, path, diagnostics) {
  if (!schema) return;
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((candidate) => {
      const local = [];
      validateJsonSchema(value, candidate, path, local);
      return local.length === 0;
    });
    if (matches.length !== 1) diagnostics.push(diagnostic('schema_one_of', path, 'Value must match exactly one allowed shape'));
    return;
  }
  if (schema.const !== undefined && value !== schema.const) {
    diagnostics.push(diagnostic('schema_const', path, `Value must equal ${schema.const}`));
    return;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    diagnostics.push(diagnostic('schema_enum', path, 'Value is not in the allowed list'));
    return;
  }
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (schema.type) {
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value === 'number' ? 'number' : typeof value;
    if (!types.includes(actual) && !(actual === 'integer' && types.includes('number')) && !(actual === 'object' && !isPlainObject(value))) {
      diagnostics.push(diagnostic('schema_type', path, `Expected ${types.join(' or ')}`));
      return;
    }
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) diagnostics.push(diagnostic('schema_min_length', path, 'String is too short'));
    if (schema.maxLength !== undefined && value.length > schema.maxLength) diagnostics.push(diagnostic('schema_max_length', path, 'String is too long'));
    if (schema.pattern && !(new RegExp(schema.pattern, 'u')).test(value)) diagnostics.push(diagnostic('schema_pattern', path, 'String has an invalid format'));
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) diagnostics.push(diagnostic('schema_minimum', path, 'Number is too small'));
    if (schema.maximum !== undefined && value > schema.maximum) diagnostics.push(diagnostic('schema_maximum', path, 'Number is too large'));
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) diagnostics.push(diagnostic('schema_min_items', path, 'Array has too few items'));
    if (schema.maxItems !== undefined && value.length > schema.maxItems) diagnostics.push(diagnostic('schema_max_items', path, 'Array has too many items'));
    if (schema.uniqueItems && new Set(value.map(stableStringify)).size !== value.length) diagnostics.push(diagnostic('schema_unique_items', path, 'Array items must be unique'));
    if (schema.items) value.forEach((entry, index) => validateJsonSchema(entry, schema.items, `${path}[${index}]`, diagnostics));
  }
  if (isPlainObject(value)) {
    if (schema.minProperties !== undefined && Object.keys(value).length < schema.minProperties) diagnostics.push(diagnostic('schema_min_properties', path, 'Object has too few fields'));
    for (const key of schema.required || []) {
      if (!(key in value)) diagnostics.push(diagnostic('schema_required', `${path}.${key}`, `Required field ${key} is missing`));
    }
    // patternProperties: a key matching a pattern is declared by it (the
    // inline model's extension keys, 2026-11-11).
    const patterns = Object.entries(schema.patternProperties || {}).map(([pattern, childSchema]) => [new RegExp(pattern, 'u'), childSchema]);
    if (schema.additionalProperties === false) {
      const properties = schema.properties || {};
      for (const key of Object.keys(value)) {
        if (!(key in properties) && !patterns.some(([pattern]) => pattern.test(key))) diagnostics.push(diagnostic('schema_additional_property', `${path}.${key}`, `Field ${key} is not allowed`));
      }
    }
    for (const [pattern, childSchema] of patterns) {
      for (const key of Object.keys(value)) if (!(key in (schema.properties || {})) && pattern.test(key)) validateJsonSchema(value[key], childSchema, `${path}.${key}`, diagnostics);
    }
    for (const [key, childSchema] of Object.entries(schema.properties || {})) {
      if (key in value) validateJsonSchema(value[key], childSchema, `${path}.${key}`, diagnostics);
    }
  }
}

// The inline model as content.paragraph holds it: what a site block's text is.
const INLINE_SCHEMA = BUILTIN_TYPE_MANIFESTS.find(({ type }) => type === 'content.paragraph').data_schema.properties.content;
function checkInline(content, path, diagnostics) {
  validateJsonSchema(content, INLINE_SCHEMA, path, diagnostics);
  validateInlineContent(content, path, diagnostics);
}

function validUrl(value) {
  // Browsers read "/\\host" like "//host": backslashes never form a local link.
  if (/^(?:\/|\.?\.\/|#)/u.test(value)) return !value.startsWith('//') && !value.includes('\\');
  try {
    return SAFE_SCHEMES.has(new globalThis.URL(value).protocol);
  } catch {
    return false;
  }
}

// A picture the host keeps in the browser (IndexedDB, before a server store)
// is shown from an object URL. Such an address is only ever one a host's
// resolveSource gave at render (simai/ui-source#71), never one a Document
// stores, and only of the page's own origin: a blob: address is the page's.
function hostBlobUrl(value) {
  const match = /^blob:(https?:\/\/[^/]+)\//u.exec(String(value));
  if (!match) return false;
  const origin = globalThis.location?.origin;
  return !origin || origin === 'null' || origin === match[1];
}

function validateInlineContent(value, path, diagnostics) {
  if (!Array.isArray(value)) return;
  for (let index = 0; index < value.length; index += 1) {
    const inline = value[index];
    if (inline?.type === 'link' && !validUrl(inline.href)) {
      diagnostics.push(diagnostic('unsafe_url', `${path}[${index}].href`, 'Link protocol is not allowed'));
    }
  }
}

// Every inline content of a node, with its path: the link rule applies to all
// of them, wherever a type keeps text.
function inlineFields(node, path) {
  const data = isPlainObject(node.data) ? node.data : {};
  const at = (key) => (Array.isArray(data[key]) ? [[data[key], `${path}.data.${key}`]] : []);
  switch (node.type) {
    case 'content.heading':
    case 'content.paragraph':
    case 'content.list-item':
      return at('content');
    case 'content.alert':
    case 'content.step':
      return at('title');
    case 'content.details':
      return at('summary');
    case 'content.figure':
      return at('caption');
    case 'content.signatures':
      return [
        ...at('title'),
        ...(Array.isArray(data.parties) ? data.parties : []).flatMap((party, index) => (isPlainObject(party)
          ? ['name', 'position', 'date'].filter((key) => Array.isArray(party[key])).map((key) => [party[key], `${path}.data.parties[${index}].${key}`])
          : [])),
      ];
    case 'content.table':
      return [
        ...at('caption'),
        ...(Array.isArray(data.rows) ? data.rows : []).flatMap((row, rowIndex) => (Array.isArray(row) ? row : [])
          .map((cell, cellIndex) => [cell, `${path}.data.rows[${rowIndex}][${cellIndex}]`])),
      ];
    default:
      return [];
  }
}

// Content rules beyond a type's own schema: links and image sources follow the
// Document's URL rule, an item type stands only in its own parent, and a
// layout holds at most one outlet.
function validateContentRules(root, diagnostics, { hostSources = false } = {}) {
  let outlets = 0;
  const visit = (node, path, parentType) => {
    if (!isPlainObject(node)) return;
    for (const [content, contentPath] of inlineFields(node, path)) validateInlineContent(content, contentPath, diagnostics);
    // With a host source resolver the stored name is the host's (media:<id>),
    // and the address it resolves to is checked where it is drawn. A media
    // reference is the Document port's own form: valid without a resolver,
    // resolved (context.media) or drawn as a placeholder at render.
    if ((node.type === 'content.figure' || node.type === 'content.media') && typeof node.data?.src === 'string' && !hostSources && !isMediaReference(node.data.src) && !validUrl(node.data.src)) {
      diagnostics.push(diagnostic('unsafe_url', `${path}.data.src`, 'Image source protocol is not allowed'));
    }
    if (node.type === 'element.button' && typeof node.data?.href === 'string' && !validUrl(node.data.href)) {
      diagnostics.push(diagnostic('unsafe_url', `${path}.data.href`, 'Link protocol is not allowed'));
    }
    if (node.type === 'form.form' && typeof node.data?.action === 'string' && !validUrl(node.data.action)) {
      diagnostics.push(diagnostic('unsafe_url', `${path}.data.action`, 'Form address protocol is not allowed'));
    }
    if (node.type === 'content.card' && typeof node.data?.action_href === 'string' && !validUrl(node.data.action_href)) {
      diagnostics.push(diagnostic('unsafe_url', `${path}.data.action_href`, 'Link protocol is not allowed'));
    }
    if (node.type === 'content.file' && typeof node.data?.href === 'string' && !isMediaReference(node.data.href) && !validUrl(node.data.href)) {
      diagnostics.push(diagnostic('unsafe_url', `${path}.data.href`, 'File address protocol is not allowed'));
    }
    // Table widths (contract edition 1.1): one weight per column, the
    // column count being the longest row's.
    if (node.type === 'content.table' && Array.isArray(node.props?.widths) && Array.isArray(node.data?.rows)) {
      const columns = Math.max(0, ...node.data.rows.map((row) => (Array.isArray(row) ? row.length : 0)));
      if (node.props.widths.length !== columns) diagnostics.push(diagnostic('table_widths_count', `${path}.props.widths`, `A table of ${columns} columns takes ${columns} widths, one per column`));
    }
    // Merged cells (content.table 1.4.0): each span inside the table, apart
    // from the others and from the head row, over empty cells only.
    if (node.type === 'content.table' && Array.isArray(node.data?.spans) && Array.isArray(node.data?.rows)) {
      const header = node.props?.header ?? 'row';
      for (const problem of contentTableSpans(node.data.rows, node.data.spans, { headRow: header === 'row' || header === 'both' }).problems) {
        diagnostics.push(diagnostic(problem.code, `${path}.data.spans[${problem.index}]`, problem.message));
      }
    }
    // A signature or a seal is a picture: an address by the URL rule or a
    // media reference the host resolves (contract edition 1.1); never bytes.
    if (node.type === 'content.signatures' && Array.isArray(node.data?.parties)) {
      node.data.parties.forEach((party, index) => {
        for (const key of SIGNATURE_PICTURES) {
          const src = party?.[key]?.src;
          if (typeof src === 'string' && !isMediaReference(src) && !validUrl(src)) {
            diagnostics.push(diagnostic('unsafe_url', `${path}.data.parties[${index}].${key}.src`, 'Image source protocol is not allowed'));
          }
        }
      });
    }
    const parent = CONTENT_ITEM_PARENTS[node.type];
    if (parent && parentType !== parent) diagnostics.push(diagnostic('content_parent_invalid', path, `${node.type} must be a direct child of ${parent}`));
    if (node.type === 'content.outlet') {
      outlets += 1;
      if (outlets > 1) diagnostics.push(diagnostic('outlet_duplicate', path, 'A layout holds the page content in one place'));
    }
    for (const [slotName, children] of Object.entries(isPlainObject(node.slots) ? node.slots : {})) {
      if (Array.isArray(children)) children.forEach((child, index) => visit(child, `${path}.slots.${slotName}[${index}]`, node.type));
    }
  };
  visit(root, '$.root', null);
}

let defaultPorts = null;

function normalizePorts(ports) {
  if (ports?.elements instanceof Map) return ports;
  if (Array.isArray(ports)) return createPortRegistry(ports);
  if (ports && Array.isArray(ports.manifests)) return createPortRegistry(ports.manifests, { bindings: ports.bindings });
  defaultPorts = defaultPorts || createPortRegistry(BUILTIN_PORT_MANIFESTS);
  return defaultPorts;
}

function normalizeRegistry(registry) {
  if (registry?.types instanceof Map) return registry;
  return createRegistry(Array.isArray(registry) ? registry : BUILTIN_TYPE_MANIFESTS);
}

export function createRegistry(manifests = BUILTIN_TYPE_MANIFESTS, renderers = {}) {
  const types = new Map();
  for (const manifest of manifests) {
    // Either form of the format name (schema-name.mjs).
    if (!isPlainObject(manifest) || !isSchema(manifest, 'simai.composition.type-manifest', 1)) throw new TypeError('composition_manifest_invalid');
    if (types.has(manifest.type)) throw new TypeError(`composition_manifest_duplicate:${manifest.type}`);
    // A type's parameter sets join its props (parameter-sets.mjs).
    types.set(manifest.type, canonical(expandParameterSets(manifest)));
  }
  return { types, renderers: new Map(Object.entries(renderers)) };
}

// A registry of the built-in types plus a product's own. createRegistry(list)
// takes the list as the whole registry, which is what a test of one type wants
// and what a product adding a type does not: the built-in layout types were
// gone from every registry made from a product's list alone, and they were not
// exported to add back (documentation trial, 2026-10-12).
export function extendRegistry(manifests = [], renderers = {}) {
  return createRegistry([...BUILTIN_TYPE_MANIFESTS, ...manifests], renderers);
}

export function compositionTypeFromSmartManifest(manifest) {
  const declaration = manifest?.composition?.declarative;
  if (!declaration) return null;
  const inputs = manifest.inputs?.properties || {};
  // Structure and request-bound data travel in separate channels: props are the
  // structure a document holds, data is what a host answers with. Both are
  // closed and both come from the component's own declared inputs.
  const pick = (names) => Object.fromEntries(Object.entries(inputs).filter(([key]) => new Set(names || []).has(key)));
  // Request-bound data is described by the component's own declared contracts,
  // not by attributes: rows and columns arrive from a host, not from markup.
  const dataProperties = Object.fromEntries(Object.entries(declaration.data || {}).map(([key, binding]) => {
    const schema = manifest.contracts?.[binding.contract];
    if (!schema) throw new TypeError(`composition_data_contract_missing:${declaration.type}:${key}`);
    return [key, schema];
  }));
  const events = Object.fromEntries((declaration.events || [])
    .filter((name) => manifest.events?.[name])
    .map((name) => [name, { summary: manifest.events[name].summary, payload: manifest.events[name].payload }]));
  const persistence = manifest.persistence
    ? {
      mode: manifest.persistence.mode,
      source_of_truth: manifest.persistence.source_of_truth,
      network_owner: manifest.persistence.network_owner,
      settings_key_prop: declaration.persistence?.settings_key_prop ?? null,
      revision_prop: declaration.persistence?.revision_prop ?? null,
    }
    : undefined;
  return {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: declaration.type,
    version: manifest.version,
    category: 'smart',
    mode: declaration.mode,
    profiles: declaration.profiles,
    data_schema: { type: 'object', additionalProperties: false, properties: dataProperties },
    props_schema: { type: 'object', additionalProperties: false, properties: pick(declaration.props) },
    presentation: declaration.presentation || { views: ['default'], presets: [], modifiers: [] },
    slots: declaration.slots || {},
    renderer: declaration.renderer,
    assets: declaration.assets || [],
    capabilities: ['html', 'hydration'],
    ...(Object.keys(events).length ? { events } : {}),
    ...(persistence ? { persistence } : {}),
  };
}

// How a node of an unregistered type is met: 'refuse' (the default, type_unknown
// makes the Document invalid) or 'placeholder' (G-32).
const UNKNOWN_MODES = new Set(['refuse', 'placeholder']);
function unknownAsPlaceholder(options) {
  const mode = options?.unknown ?? 'refuse';
  if (!UNKNOWN_MODES.has(mode)) throw new TypeError(`composition_unknown_mode_invalid:${String(mode)}`);
  return mode === 'placeholder';
}

// options.embedded (simai/ui-source#60): the Document is drawn inside a host
// page that holds its own main landmark -- an editor's canvas. layout.page and
// a main layout.region are drawn as plain elements marked
// data-sf-composition-landmark="main", so the page keeps one main. The default,
// false, is what a publishing host keeps; anything but a boolean throws.
function renderEmbedded(options) {
  const embedded = options?.embedded === undefined ? false : options.embedded;
  if (typeof embedded !== 'boolean') throw new TypeError(`composition_embedded_invalid:${String(embedded)}`);
  return embedded;
}

// The placeholder of a node whose type the host does not know: its type as
// text, its id kept for the editor's selection, nothing of its data or slots.
const unknownPlaceholder = (node) => `<div class="sf-composition-unknown" role="note" data-sf-composition-type="${escapeHtml(node.type)}" data-sf-composition-id="${escapeHtml(node.id)}">${escapeHtml(node.type)}</div>`;

// options.editing (the block standard, core.runtime 1.81.0): the Document is
// drawn for an editor, and the renderers write the marks that tie the drawing
// to field paths, list items, tables and places (block-standard.mjs). The
// default, false, is what a publishing host keeps: the HTML carries no mark.
function renderEditing(options) {
  const editing = options?.editing === undefined ? false : options.editing;
  if (typeof editing !== 'boolean') throw new TypeError(`composition_editing_invalid:${String(editing)}`);
  return editing;
}

// The editor manifests a node's fields are read from: the SIMAI Framework's
// own and a host's (options.editorManifests), by type and exact version.
let builtinEditors = null;
function editorManifestIndex(given) {
  builtinEditors = builtinEditors || new Map(BUILTIN_EDITOR_MANIFESTS.map((entry) => [`${entry.type}@${entry.type_version}`, entry]));
  if (!Array.isArray(given) || given.length === 0) return builtinEditors;
  const index = new Map(builtinEditors);
  for (const entry of given) if (isPlainObject(entry) && typeof entry.type === 'string') index.set(`${entry.type}@${entry.type_version}`, entry);
  return index;
}
const inPlaceFields = (index, manifest) => (index.get(`${manifest?.type}@${manifest?.version}`)?.fields || []).filter((field) => isPlainObject(field) && field.plane === 'data' && inPlaceKind(field));

/**
 * Validates a Document: {valid, diagnostics, notices?}. Each diagnostic and
 * notice carries {code, pointer, node?, path, message}: pointer a JSON
 * Pointer (RFC 6901) into the Document, node the nearest node's id, path the
 * 1.1 form (deprecated, kept until edition 2.0.0).
 */
// The whole tree read so; the same object when nothing changes.
function readColumnValues(document) {
  let changed = false;
  const visit = (node) => {
    if (!isPlainObject(node)) return node;
    let next = readTableColumns(node);
    if (next !== node) changed = true;
    if (isPlainObject(next.slots)) {
      const slots = {};
      let slotChanged = false;
      for (const [name, children] of Object.entries(next.slots)) {
        if (!Array.isArray(children)) { slots[name] = children; continue; }
        const read = children.map(visit);
        if (read.some((child, index) => child !== children[index])) slotChanged = true;
        slots[name] = read;
      }
      if (slotChanged) next = { ...next, slots };
    }
    return next;
  };
  if (!isPlainObject(document) || !isPlainObject(document.root)) return document;
  const root = visit(document.root);
  return changed ? { ...document, root } : document;
}

export function validate(document, registry = undefined, options = {}) {
  return located(checkDocument(document, registry, options), document);
}

// A report with pointers (edition 1.2): diagnostics and notices.
function located(result, document) {
  if (!isPlainObject(result)) return result;
  return {
    ...result,
    ...(Array.isArray(result.diagnostics) ? { diagnostics: withPointers(result.diagnostics, document) } : {}),
    ...(Array.isArray(result.notices) ? { notices: withPointers(result.notices, document) } : {}),
  };
}

function checkDocument(stored, registry = undefined, options = {}) {
  // A scalar value per column is read as its array (readTableColumns).
  const document = readColumnValues(stored);
  const diagnostics = [];
  const notices = [];
  const resolvedRegistry = normalizeRegistry(registry);
  const limits = { ...DEFAULT_LIMITS, ...(options.limits || {}) };
  const supportedExtensions = new Set([ENDPOINT_EXTENSION, ...(options.supportedExtensions || [])]);
  let serialized;
  try {
    serialized = JSON.stringify(document);
  } catch {
    return { valid: false, diagnostics: [diagnostic('document_not_json', '$', 'Document must be JSON serializable')] };
  }
  if (new globalThis.TextEncoder().encode(serialized).byteLength > limits.maxDocumentBytes) diagnostics.push(diagnostic('document_too_large', '$', 'Document exceeds the byte limit'));
  if (!isPlainObject(document)) return { valid: false, diagnostics: [diagnostic('document_invalid', '$', 'Document must be an object')] };
  pushUnknownFields(document, DOCUMENT_FIELDS, '$', diagnostics);
  if (!isSchema(document, 'simai.composition.document', 1)) diagnostics.push(diagnostic('schema_unknown', '$.schema', `Expected ${DOCUMENT_SCHEMA}, or simai.composition.document with schema_version 1`));
  if (typeof document.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/u.test(document.id)) diagnostics.push(diagnostic('document_id_invalid', '$.id', 'Document id is invalid'));
  const knownProfile = PROFILES.has(document.profile);
  if (!knownProfile) diagnostics.push(diagnostic('profile_unknown', '$.profile', 'Profile is not supported'));
  if (document.locale !== undefined && (typeof document.locale !== 'string' || !/^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/u.test(document.locale))) diagnostics.push(diagnostic('locale_invalid', '$.locale', 'Locale is invalid'));
  if (document.extensions !== undefined) validateExtensions(document.extensions, '$.extensions', diagnostics, supportedExtensions);
  supersededExtensions(document.extensions, '$.extensions', notices);
  scanForbiddenKeys(document, '$', diagnostics);

  const ids = new Set();
  let nodeCount = 0;
  const editors = editorManifestIndex(options.editorManifests);
  // lineage: the ancestors, outermost first, {type, depth} (the place's depth).
  const visit = (node, path, depth, lineage = []) => {
    nodeCount += 1;
    if (nodeCount > limits.maxNodes) return;
    if (depth > limits.maxDepth) diagnostics.push(diagnostic('depth_limit', path, 'Composition is too deeply nested'));
    if (!isPlainObject(node)) {
      diagnostics.push(diagnostic('node_invalid', path, 'Node must be an object'));
      return;
    }
    pushUnknownFields(node, NODE_FIELDS, path, diagnostics);
    if (typeof node.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/u.test(node.id)) diagnostics.push(diagnostic('node_id_invalid', `${path}.id`, 'Node id is invalid'));
    else if (ids.has(node.id)) diagnostics.push(diagnostic('node_id_duplicate', `${path}.id`, `Duplicate node id ${node.id}`));
    else ids.add(node.id);
    const manifest = resolvedRegistry.types.get(node.type);
    if (!manifest) {
      // unknown: 'placeholder' (G-32, for an editor's canvas): a node of a
      // type this host does not know is a notice, not a refusal; render draws
      // it as a placeholder and the rest of the page. Its own data and slots
      // are left unread. The default stays strict: a publishing host refuses.
      const unknown = diagnostic('type_unknown', `${path}.type`, `Unknown type ${node.type || ''}`);
      if (unknownAsPlaceholder(options) && typeof node.type === 'string' && node.type) notices.push(unknown);
      else diagnostics.push(unknown);
      return;
    }
    // An unknown profile is one diagnostic ($.profile): no type lists it, so a
    // per-node check would repeat it once for every node of the Document.
    if (knownProfile && !manifest.profiles.includes(document.profile)) diagnostics.push(diagnostic('type_profile_unsupported', `${path}.type`, `${node.type} does not support ${document.profile}`));
    const before = diagnostics.length;
    validateJsonSchema(node.data || {}, manifest.data_schema, `${path}.data`, diagnostics);
    // The block standard (F4): a field edited in place holds what its kind
    // says, within its limits. Where the schema already refused the value its
    // reason stands alone; the kind adds what the schema cannot say.
    const refused = diagnostics.slice(before).map((entry) => entry.path);
    for (const field of inPlaceFields(editors, manifest)) {
      const at = `${path}.data.${field.target}`;
      if (refused.some((entry) => entry === at || entry.startsWith(`${at}.`) || entry.startsWith(`${at}[`))) continue;
      const data = isPlainObject(node.data) ? node.data : {};
      diagnostics.push(...checkFieldValue(field, data[field.target], at, { present: field.target in data }));
    }
    // A layout parameter may hold a value per breakpoint (utilities.mjs): each
    // value is checked on its own, the rest of the props as before.
    const responsive = checkResponsiveProps(node.props || {}, manifest.props_schema, `${path}.props`, validateJsonSchema);
    diagnostics.push(...responsive.diagnostics);
    validateJsonSchema(responsive.props, responsive.schema || manifest.props_schema, `${path}.props`, diagnostics);
    // A block's own modifiers never refuse a Document: a class no utility rule
    // knows is left out of the HTML and reported.
    notices.push(...modifierNotices(node, { rules: options.utilityRules }).notices);
    if (isComposed(manifest)) {
      const instance = validateComposedInstance(node, manifest, resolvedRegistry, path, checkInline);
      diagnostics.push(...instance.diagnostics);
      notices.push(...instance.notices);
      const depth = (options.composedDepth || 0) + 1;
      if (depth > MAX_COMPOSED_DEPTH) diagnostics.push(diagnostic('composed_depth_limit', path, 'Site blocks are nested too deeply'));
      else {
        const expanded = checkDocument({ ...document, root: expandComposed(node, manifest) }, resolvedRegistry, { ...options, composedDepth: depth });
        // The Document's own profile diagnostic is already reported once.
        diagnostics.push(...expanded.diagnostics.filter(({ code }) => code !== 'profile_unknown').map((entry) => ({ ...entry, path: `${path}.composed${entry.path.replace(/^\$\.root/u, '').replace(/^\$/u, '')}` })));
        notices.push(...(expanded.notices || []));
      }
    }
    if (node.presentation !== undefined) {
      if (!isPlainObject(node.presentation)) diagnostics.push(diagnostic('presentation_invalid', `${path}.presentation`, 'Presentation must be an object'));
      else {
        pushUnknownFields(node.presentation, PRESENTATION_FIELDS, `${path}.presentation`, diagnostics);
        const contract = manifest.presentation || {};
        if (node.presentation.view && !(contract.views || []).includes(node.presentation.view)) diagnostics.push(diagnostic('view_unknown', `${path}.presentation.view`, 'View is not registered'));
        if (node.presentation.preset && !(contract.presets || []).includes(node.presentation.preset)) diagnostics.push(diagnostic('preset_unknown', `${path}.presentation.preset`, 'Preset is not registered'));
        if (node.presentation.modifiers !== undefined) {
          if (!Array.isArray(node.presentation.modifiers)) diagnostics.push(diagnostic('modifiers_invalid', `${path}.presentation.modifiers`, 'Modifiers must be an array'));
          else for (const modifier of node.presentation.modifiers) if (!(contract.modifiers || []).includes(modifier)) diagnostics.push(diagnostic('modifier_unknown', `${path}.presentation.modifiers`, `Modifier ${modifier} is not registered`));
        }
      }
    }
    if (node.extensions !== undefined) validateExtensions(node.extensions, `${path}.extensions`, diagnostics, supportedExtensions);
    supersededExtensions(node.extensions, `${path}.extensions`, notices);
    if (node.bindings !== undefined) {
      if (!Array.isArray(node.bindings)) diagnostics.push(diagnostic('bindings_invalid', `${path}.bindings`, 'Bindings must be an array'));
      else node.bindings.forEach((binding, index) => {
        const bindingPath = `${path}.bindings[${index}]`;
        if (!isPlainObject(binding)) diagnostics.push(diagnostic('binding_invalid', bindingPath, 'Binding must be an object'));
        else {
          pushUnknownFields(binding, BINDING_FIELDS, bindingPath, diagnostics);
          for (const key of ['owner', 'ref', 'target']) if (typeof binding[key] !== 'string' || !binding[key]) diagnostics.push(diagnostic('binding_field_invalid', `${bindingPath}.${key}`, `${key} is required`));
          if (binding.revision !== undefined && (typeof binding.revision !== 'string' || !binding.revision)) diagnostics.push(diagnostic('binding_revision_invalid', `${bindingPath}.revision`, 'Revision must be a non-empty string'));
        }
      });
    }
    const slots = node.slots || {};
    if (!isPlainObject(slots)) {
      diagnostics.push(diagnostic('slots_invalid', `${path}.slots`, 'Slots must be an object'));
      return;
    }
    if (manifest.mode === 'leaf' && Object.keys(slots).length) diagnostics.push(diagnostic('leaf_slots_forbidden', `${path}.slots`, 'Leaf type cannot contain slots'));
    for (const [slotName, children] of Object.entries(slots)) {
      const slot = manifest.slots?.[slotName];
      if (!slot) {
        diagnostics.push(diagnostic('slot_unknown', `${path}.slots.${slotName}`, `Slot ${slotName} is not registered`));
        continue;
      }
      if (!Array.isArray(children)) {
        diagnostics.push(diagnostic('slot_children_invalid', `${path}.slots.${slotName}`, 'Slot children must be an array'));
        continue;
      }
      if (children.length > limits.maxChildrenPerSlot || children.length > slot.max || children.length < slot.min) diagnostics.push(diagnostic('slot_cardinality', `${path}.slots.${slotName}`, 'Slot child count is outside the allowed range'));
      children.forEach((child, index) => {
        const childManifest = resolvedRegistry.types.get(child?.type);
        if (childManifest && slot.types && !slot.types.includes(child.type)) diagnostics.push(diagnostic('slot_child_type_forbidden', `${path}.slots.${slotName}[${index}]`, `${child.type} is not allowed in this slot`));
        if (childManifest && slot.categories && !slot.categories.includes(childManifest.category)) diagnostics.push(diagnostic('slot_child_category_forbidden', `${path}.slots.${slotName}[${index}]`, `${childManifest.category} is not allowed in this slot`));
        if (childManifest && slot.groups && !entryGroups(catalogueEntry(childManifest)).some((group) => slot.groups.map(catalogueGroup).includes(group))) diagnostics.push(diagnostic('slot_child_group_forbidden', `${path}.slots.${slotName}[${index}]`, `${child.type} is not in a group this place accepts (${slot.groups.join(', ')})`));
        // The block standard (F2): accepts none, exclude, depth.
        if (childManifest) diagnostics.push(...placeProblems(slot, node.type, child, lineage, `${path}.slots.${slotName}[${index}]`));
        visit(child, `${path}.slots.${slotName}[${index}]`, depth + 1, [...lineage, { type: node.type, depth: slot.depth }]);
      });
    }
    for (const [slotName, slot] of Object.entries(manifest.slots || {})) {
      if (slot.min > 0 && !(slotName in slots)) diagnostics.push(diagnostic('slot_required', `${path}.slots.${slotName}`, `Slot ${slotName} is required`));
    }
  };
  visit(document.root, '$.root', 1);
  if (nodeCount > limits.maxNodes) diagnostics.push(diagnostic('node_limit', '$.root', 'Composition has too many nodes'));
  else {
    validateRegionRules(document.root, resolvedRegistry, diagnostics);
    validateContentRules(document.root, diagnostics, { hostSources: typeof options.resolveSource === 'function' });
    resolveRoutes(document.root, resolvedRegistry, normalizePorts(options.ports), diagnostics);
    validateDataRules(document.root, resolvedRegistry, options.shapes, diagnostics);
  }
  return { valid: diagnostics.length === 0, diagnostics, ...(notices.length ? { notices } : {}) };
}

function collectDependencies(node, manifest, output) {
  for (const asset of manifest.assets || []) output.assets.add(asset);
  for (const binding of node.bindings || []) output.bindings.set(`${binding.owner}:${binding.ref}:${binding.target}:${binding.revision || ''}`, canonical(binding));
}

export async function normalize(document, registry = undefined, options = {}) {
  return located(await normalizeDocument(document, registry, options), document);
}

async function normalizeDocument(document, registry = undefined, options = {}) {
  const resolvedRegistry = normalizeRegistry(registry);
  const result = checkDocument(document, resolvedRegistry, options);
  if (!result.valid) return { document: null, digest: null, dependencies: { assets: [], bindings: [] }, diagnostics: result.diagnostics };
  const normalized = canonical(JSON.parse(JSON.stringify(readColumnValues(document))));
  const dependencies = { assets: new Set(), bindings: new Map() };
  const visit = (node, depth = 0) => {
    const manifest = resolvedRegistry.types.get(node.type);
    if (!manifest) return;
    collectDependencies(node, manifest, dependencies);
    // A site block needs what the blocks of its tree need.
    if (isComposed(manifest) && depth < MAX_COMPOSED_DEPTH) visit(expandComposed(node, manifest), depth + 1);
    Object.values(node.slots || {}).flat().forEach((child) => visit(child, depth));
  };
  visit(normalized.root);
  const notices = [...(result.notices || []), ...await settleForeignHashes(normalized.root)];
  return {
    ...(notices.length ? { notices } : {}),
    document: normalized,
    digest: await sha256(stableStringify(normalized)),
    dependencies: {
      assets: [...dependencies.assets].sort(),
      bindings: [...dependencies.bindings.values()].sort((left, right) => stableStringify(left).localeCompare(stableStringify(right))),
    },
    diagnostics: [],
  };
}

// content.foreign (F2.2): the hash of raw is written where it is missing and
// checked where it is present. A mismatch keeps the block as it is, is
// reported, and the block is not drawn.
async function settleForeignHashes(root) {
  const notices = [];
  const visit = async (node, path) => {
    if (!isPlainObject(node)) return;
    if (node.type === 'content.foreign' && isPlainObject(node.data) && typeof node.data.raw === 'string') {
      const hash = `sha256:${await sha256(node.data.raw)}`;
      if (node.data.hash === undefined) node.data.hash = hash;
      else if (node.data.hash !== hash) notices.push(diagnostic('foreign_hash_mismatch', `${path}.data.hash`, 'The hash does not match raw; the block is kept and not drawn', { id: node.id }));
    }
    for (const [name, children] of Object.entries(isPlainObject(node.slots) ? node.slots : {})) {
      if (Array.isArray(children)) for (const [index, child] of children.entries()) await visit(child, `${path}.slots.${name}[${index}]`);
    }
  };
  await visit(root, '$.root');
  return notices;
}

// content.foreign 1.1.0: the producer's plain text of the block, drawn as
// escaped paragraphs (one empty line apart; a single line end a <br>). raw
// is never drawn.
const hasForeignText = (node) => typeof node?.data?.text === 'string' && node.data.text.trim() !== '';
function foreignText(node) {
  if (!hasForeignText(node)) return '';
  const paragraphs = node.data.text.replaceAll('\r\n', '\n').split(/\n[ \t]*\n+/u).map((part) => part.trim()).filter(Boolean);
  return `<div data-sf-foreign-text="${escapeHtml(node.data.source)}"${id(node)}>${paragraphs.map((part) => `<p>${part.split('\n').map(escapeHtml).join('<br>')}</p>`).join('')}</div>`;
}

const FOREIGN_SOURCE_NAMES = Object.freeze({ markdown: 'Markdown', editorjs: 'Editor.js', html: 'HTML' });
// The editor's view of a foreign block: inert, its source and, for an
// Editor.js block, the tool's name, as escaped text. raw is never markup.
function foreignPlaceholder(node) {
  let tool = '';
  if (node.data.source === 'editorjs') {
    try {
      const parsed = JSON.parse(node.data.raw);
      if (typeof parsed?.type === 'string' && /^[A-Za-z0-9_-]{1,64}$/u.test(parsed.type)) tool = parsed.type;
    } catch { /* not a block: the source alone */ }
  }
  const label = `${FOREIGN_SOURCE_NAMES[node.data.source] || node.data.source}${tool ? ` · ${tool}` : ''}`;
  return `<div class="sf-composition-unknown" role="note" data-sf-composition-type="content.foreign" data-sf-composition-id="${escapeHtml(node.id)}">${escapeHtml(label)}</div>`;
}

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const MARK_ELEMENTS = Object.freeze({ strong: 'strong', em: 'em', code: 'code', strike: 's' });
// What a form field without a value and without a label draws: a blank line to fill in.
export const FIELD_BLANK = '________';
// The pictures of a party of content.signatures (contract edition 1.1).
const SIGNATURE_PICTURES = Object.freeze(['signature', 'seal']);
// A paragraph's blank content (structured content kit 5.0.0): every inline
// node a text run of white space only (ASCII white space -- tab, line feed,
// form feed, carriage return, space -- and the no-break space U+00A0, in any
// marks) or a soft break. An empty list is blank. A link, an atom or a form
// field is never blank: it draws something, or says what is missing.
const BLANK_TEXT = /^[\t\n\f\r \u00a0]*$/u;
function isBlankInline(content) {
  if (!Array.isArray(content)) return true;
  return content.every((inline) => (inline?.type === 'text' && typeof inline.value === 'string' && BLANK_TEXT.test(inline.value)) || inline?.type === 'break');
}
// Drawn for an editor: the block standard's options.editing, or an editor's
// canvas as sf-editor draws it today (unknown: 'placeholder', preview: true).
// A publishing host passes none of them.
function drawnForEditor(context) {
  return context?.options?.editing === true || context?.options?.unknown === 'placeholder' || context?.preview === true;
}
function renderInline(content) {
  return (content || []).map((inline) => {
    if (inline.type === 'link') return `<a href="${escapeHtml(inline.href)}">${renderInline(inline.children)}</a>`;
    // A soft line break (inline model 1.2.0) inside the marks it carries.
    // Its extension keys (inline model) draw nothing.
    if (inline.type === 'break' && (inline.marks === undefined || Array.isArray(inline.marks))) {
      return (inline.marks || []).reduce((output, mark) => (MARK_ELEMENTS[mark] ? `<${MARK_ELEMENTS[mark]}>${output}</${MARK_ELEMENTS[mark]}>` : output), '<br>');
    }
    // The form field (inline model 1.4.0): its value in its marks; a field
    // not filled draws its label, else a blank line, marked missing, so a
    // missing value is never silently blank.
    if (inline.type === 'field') {
      if (!isInlineField(inline)) return '';
      const filled = isFieldFilled(inline);
      let output = escapeHtml(filled ? inline.value : (inline.label ?? FIELD_BLANK));
      for (const mark of inline.marks || []) output = MARK_ELEMENTS[mark] ? `<${MARK_ELEMENTS[mark]}>${output}</${MARK_ELEMENTS[mark]}>` : output;
      return filled
        ? `<span data-sf-field="${escapeHtml(inline.ref)}">${output}</span>`
        : `<span class="color-on-surface-variant" data-sf-field="${escapeHtml(inline.ref)}" data-sf-field-missing="">${output}</span>`;
    }
    if (inline.type !== 'text') {
      // An atom draws its own element, its props escaped as text; anything
      // else (validation refuses it) draws nothing rather than "undefined".
      const view = inlineComponentView(inline);
      if (!view) return '';
      const attributes = view.attributes.map(([name, value]) => (value === '' ? ` ${name}` : ` ${name}="${escapeHtml(value)}"`)).join('');
      return `<${view.tag}${attributes}>${escapeHtml(view.text)}</${view.tag}>`;
    }
    let output = escapeHtml(inline.value);
    // A mark outside the closed list (validation refuses it) draws no element.
    for (const mark of inline.marks || []) output = MARK_ELEMENTS[mark] ? `<${MARK_ELEMENTS[mark]}>${output}</${MARK_ELEMENTS[mark]}>` : output;
    return output;
  }).join('');
}

const id = (node) => ` data-sf-composition-id="${escapeHtml(node.id)}"`;
// Docara's ratio words and the figure's modifier: 16/9 is sf-figure--ratio-16x9.
const ratioClass = (ratio) => (ratio && ratio !== 'auto' ? ` sf-figure--ratio-${ratio.replace('/', 'x')}` : '');
const ALERT_ICONS = { neutral: 'info', info: 'info', success: 'check_circle', warning: 'warning', error: 'error' };
const GRID_COLUMNS = {
  1: 'grid-col-1',
  2: 'grid-col-1 md:grid-col-2',
  3: 'grid-col-1 md:grid-col-2 lg:grid-col-3',
  4: 'grid-col-1 md:grid-col-2 lg:grid-col-4',
};

function renderImage(data) {
  const size = ['width', 'height'].filter((key) => Number.isInteger(data[key])).map((key) => ` ${key}="${data[key]}"`).join('');
  return `<img src="${escapeHtml(data.src)}" alt="${escapeHtml(data.alt)}"${size} loading="lazy" decoding="async">`;
}

// sf-download-file's row, drawn as a plain link: it downloads with no script,
// the name falls back to the address's last part, and the size reads in the
// Document's language.
// The card's header (content.card 1.1.0, owner decision C231): the title as
// the card's title -- an h3, which the card draws at its title step whatever
// the level -- and one action at its end, an icon link of size 1/2 in the
// quiet on-surface look (component.card .sf-card-header). Nothing when the
// card has neither.
function renderCardHeader(node, marks = NO_MARKS) {
  const data = node.data || {};
  const title = (Array.isArray(data.title) && data.title.length) || marks.editing ? `<h3${marks.field('title')}>${renderInline(data.title)}</h3>` : '';
  const action = typeof data.action_icon === 'string' && typeof data.action_label === 'string' && typeof data.action_href === 'string' && validUrl(data.action_href)
    ? `<a class="sf-icon-button sf-icon-button--icon sf-icon-button--ghost sf-icon-button--on-surface sf-icon-button--size-1/2" href="${escapeHtml(data.action_href)}" aria-label="${escapeHtml(data.action_label)}"><i class="sf-icon" aria-hidden="true">${escapeHtml(data.action_icon)}</i></a>`
    : '';
  return title || action ? `<div class="sf-card-header">${title}${action}</div>` : '';
}

function renderFile(node, locale) {
  const { href, label, mime, size } = node.data;
  const name = label || fileNameFromAddress(href) || href;
  const type = mime ? ` type="${escapeHtml(mime)}"` : '';
  const sizeText = Number.isInteger(size) ? formatFileSize(size, fileSizeUnits(locale), locale) : '';
  const sizePart = sizeText ? `<span class="sf-download-file__size sf-download-file-file-size">${escapeHtml(sizeText)}</span>` : '';
  return `<a class="sf-download-file" href="${escapeHtml(href)}" download${type}${id(node)}><span class="sf-download-file__body sf-download-file-wrap"><span class="sf-download-file__main sf-download-file-container"><i class="sf-download-file__icon sf-icon" aria-hidden="true">${fileIcon(mime)}</i><span class="sf-download-file__name sf-download-file-file-name">${escapeHtml(name)}</span></span>${sizePart}</span></a>`;
}

// content.signatures (contract edition 1.1): the title, then one column per
// party (two from md up): role, the signature and seal pictures, name,
// position and date. A picture whose media reference the host did not
// resolve keeps its place, marked unresolved, like a figure's.
function renderSignatures(node) {
  const data = node.data || {};
  const line = (content, classes = '') => (Array.isArray(content) && content.length ? `<div${classes ? ` class="${classes}"` : ''}>${renderInline(content)}</div>` : '');
  const picture = (entry, key) => {
    if (!isPlainObject(entry) || typeof entry.src !== 'string') return '';
    const alt = escapeHtml(entry.alt ?? '');
    if (entry.unresolved) return `<span role="img" aria-label="${alt}" data-sf-signature-${key}="" data-sf-media-unresolved="${escapeHtml(entry.src)}"></span>`;
    return `<img src="${escapeHtml(entry.src)}" alt="${alt}" height="64" loading="lazy" decoding="async" data-sf-signature-${key}="">`;
  };
  const parties = (Array.isArray(data.parties) ? data.parties : []).map((party) => {
    const pictures = SIGNATURE_PICTURES.map((key) => picture(party[key], key)).join('');
    return `<div class="flex flex-col gap-1 min-w-0" data-sf-signature-party="">${party.role ? `<div class="weight-medium">${escapeHtml(party.role)}</div>` : ''}${pictures ? `<div class="flex gap-2 items-cross-center">${pictures}</div>` : ''}${line(party.name)}${line(party.position, 'color-on-surface-variant')}${line(party.date, 'color-on-surface-variant')}</div>`;
  }).join('');
  const title = Array.isArray(data.title) && data.title.length ? `<div class="weight-medium">${renderInline(data.title)}</div>` : '';
  return `<div class="flex flex-col gap-2" data-sf-signatures=""${id(node)}>${title}<div class="grid grid-col-1 md:grid-col-2 gap-3">${parties}</div></div>`;
}

// Without marks (a published page): the writer answers '' for every mark.
const NO_MARKS = markWriter(false);

function renderTable(node, marks = NO_MARKS) {
  const { rows } = node.data;
  const header = node.props?.header ?? 'row';
  const headRow = header === 'row' || header === 'both';
  const headColumn = header === 'column' || header === 'both';
  const align = Array.isArray(node.props?.align) ? node.props.align : [];
  const stripe = node.props?.look === 'stripe';
  // Merged cells (content.table 1.4.0): the spans that stand, each on its
  // anchor cell; the cells they cover are not drawn.
  const { spans } = contentTableSpans(rows, node.data.spans, { headRow });
  const anchors = new Map(spans.map((span) => [`${span.row}:${span.column}`, span]));
  const covered = new Set(spans.flatMap((span) => Array.from({ length: span.rows * span.columns }, (unused, at) => `${span.row + Math.floor(at / span.columns)}:${span.column + (at % span.columns)}`))
    .filter((key) => !anchors.has(key)));
  const width = Math.max(0, ...rows.map((cells) => cells.length));
  // A table whose cells span writes the cell marks the table utilities read
  // (C467): where a cell stands is no longer its place in its row.
  const marked = spans.length > 0;
  const cellMarks = (rowIndex, column, span) => {
    if (!marked) return '';
    const words = [];
    if (column === 0) words.push('first');
    if (column + (span?.columns ?? 1) === width) words.push('last');
    if (column % 2 === 1) words.push('even');
    if (rowIndex + (span?.rows ?? 1) === rows.length) words.push('bottom');
    return ` data-sf-cell="${words.join(' ')}"`;
  };
  // The frame sets every cell to the start; a column set otherwise says so on
  // its cells with the text-align utility class, never a style attribute, so
  // the rendered HTML stays within a strict CSP (2026-11-10 review, P8).
  const cellClass = (index) => (align[index] === 'center' || align[index] === 'end' ? ` class="text-${align[index]}"` : '');
  const cell = (content, rowIndex, index, tag, scope) => {
    const span = anchors.get(`${rowIndex}:${index}`);
    // A head cell keeps col (row): over spanned columns (rows) the scope
    // covers each of them; colgroup and rowgroup would need col and row
    // groups the table does not draw.
    const extent = `${span?.columns > 1 ? ` colspan="${span.columns}"` : ''}${span?.rows > 1 ? ` rowspan="${span.rows}"` : ''}`;
    return `<${tag}${scope ? ` scope="${scope}"` : ''}${extent}${cellClass(index)}${cellMarks(rowIndex, index, span)}>${renderInline(content)}</${tag}>`;
  };
  const row = (cells, rowIndex, inHead) => `<tr>${cells.map((content, index) => (covered.has(`${rowIndex}:${index}`) ? ''
    : inHead ? cell(content, rowIndex, index, 'th', 'col')
      : headColumn && index === 0 ? cell(content, rowIndex, index, 'th', 'row') : cell(content, rowIndex, index, 'td', null))).join('')}</tr>`;
  // Drawn for editing, an empty caption is drawn too, so it can be typed in place.
  const caption = Array.isArray(node.data.caption) || marks.editing ? `<caption${marks.field('caption')}>${renderInline(node.data.caption)}</caption>` : '';
  const head = headRow ? `<thead>${row(rows[0], 0, true)}</thead>` : '';
  const first = headRow ? 1 : 0;
  let body = '';
  if (marked) {
    // Each band of rows that a row span ties together is a tbody of its own,
    // odd or even, so a stripe and the row under the pointer take the band
    // whole and a merged cell never stands half on a stripe.
    let band = 0;
    for (let start = first; start < rows.length;) {
      let end = start;
      for (let at = start; at <= end; at += 1) for (const span of spans) if (span.row === at) end = Math.max(end, at + span.rows - 1);
      const parity = band % 2 === 0 ? 'odd' : 'even';
      body += `<tbody data-sf-band="${parity}">${rows.slice(start, end + 1).map((cells, offset) => row(cells, start + offset, false)).join('')}</tbody>`;
      band += 1;
      start = end + 1;
    }
  } else {
    const drawn = rows.slice(first).map((cells, offset) => row(cells, first + offset, false)).join('');
    body = drawn ? `<tbody>${drawn}</tbody>` : '';
  }
  const table = `${caption}${head}${body}`;
  // No frame, with stripes (owner 2026-12-12, Larena msg-30c0accb): the
  // look Docara gives its tables, in a block that scrolls sideways when the
  // columns do not fit. The table has no margin in either look; the space
  // under the block is the composition sheet's, on this wrapper.
  if (stripe) return `<div class="overflow-x-auto"${id(node)}><table class="table table-stripe m-0"${marks.table('rows')}>${table}</table></div>`;
  return `<div class="table-frame"${id(node)}><table class="table"${marks.table('rows')}>${table}</table></div>`;
}

function renderCode(node, marks = NO_MARKS) {
  const lang = node.props?.lang;
  const language = lang ? ` class="language-${escapeHtml(lang)}" data-lang="${escapeHtml(lang)}"` : '';
  const lines = node.props?.numbers === true ? ' data-lines' : '';
  const code = `<div class="sf-highlight"${node.props?.title ? '' : id(node)}><pre><code${language}${lines}${marks.field('code')}>${escapeHtml(node.data.code)}</code></pre></div>`;
  if (!node.props?.title) return code;
  return `<figure class="flex flex-col gap-1/2 m-0"${id(node)}><figcaption class="text-1/2 weight-medium color-on-surface-variant">${escapeHtml(node.props.title)}</figcaption>${code}</figure>`;
}

function renderTabs(node, slots, marks = NO_MARKS) {
  const tabs = node.slots.tabs;
  const panels = slots.tabsList || [];
  const label = node.data?.label ? ` aria-label="${escapeHtml(node.data.label)}"` : '';
  // The first tab is selected; the tabs runtime adds roles, ids and keys.
  // Drawn for editing (core.runtime 1.98.0), a tab's button is its handle
  // (the tab's own element is its panel) and its label the tab's name field.
  const buttons = tabs.map((tab, index) => `<button type="button" class="sf-button sf-button--default sf-button--primary sf-button--size-1${index === 0 ? ' selected' : ''}"${marks.handle(tab.id)}><span class="sf-button-text-container"${marks.field('label')}>${escapeHtml(tab.data.label)}</span></button>`).join('');
  // A tab's panel is the tab's element and holds its place (default).
  const bodies = tabs.map((tab, index) => `<div class="sf-tabs-main-tab${index === 0 ? ' selected' : ''}"${id(tab)}${marks.slot('default')}${index === 0 ? '' : ' hidden'}>${panels[index] || ''}</div>`).join('');
  return `<div class="sf-tabs sf-tabs--underline flex flex-col"${id(node)}><div class="sf-tabs-top-container"><div class="sf-tabs-top flex"${label}>${buttons}</div></div><div class="sf-tabs-main-container"${marks.slot('tabs')}>${bodies}</div></div>`;
}

// A step's own kind (content.step 1.4.0) wins over the place the steps'
// current gives it: done draws the done marker, current the current one,
// default the plain one. A step without a kind takes it from current.
const STEP_STATES = Object.freeze({ done: ' sf-procedure-step--complete', current: ' sf-procedure-step--current', default: '' });
function renderSteps(node, slots, marks = NO_MARKS) {
  const steps = node.slots.steps;
  const items = slots.stepsList || [];
  const current = Number.isInteger(node.props?.current) ? node.props.current : null;
  const layout = node.props?.layout === 'list' ? ' sf-procedure--list' : '';
  return `<ol class="sf-procedure${layout}"${id(node)}${marks.slot('steps')}>${steps.map((step, index) => {
    const number = index + 1;
    const derived = current === null ? 'default' : number < current ? 'done' : number === current ? 'current' : 'default';
    const kind = Object.hasOwn(STEP_STATES, step.props?.kind) ? step.props.kind : derived;
    return `<li class="sf-procedure-step${STEP_STATES[kind]}"${id(step)}${kind === 'current' ? ' aria-current="step"' : ''}>${items[index] || ''}</li>`;
  }).join('')}</ol>`;
}

function renderMedia(node, slots) {
  const figure = `<figure class="sf-figure${ratioClass(node.props?.ratio ?? '16/9')}"><div class="sf-figure-media">${renderImage(node.data)}</div></figure>`;
  const text = `<div class="min-w-0">${slots.default || ''}</div>`;
  const parts = node.props?.side === 'left' ? figure + text : text + figure;
  return `<div class="grid grid-col-1 md:grid-col-2 gap-3 items-cross-center"${id(node)}>${parts}</div>`;
}

// The words an element prints until the author writes its own, in the
// Document's language (English when there is none for it).
// core/js/lang/composition: English built in, the other languages from a
// language file, registered for sf-composition (C282).
const ELEMENT_PLACEHOLDERS = ELEMENT_WORDS;
// The fields whose name has a word of its own when they have no label (forms, 2026-11-04).
const NAMED_FIELDS = new Set(['name', 'phone', 'email', 'message']);
const fieldLabel = (node, locale) => node.data?.label || placeholder(locale, NAMED_FIELDS.has(node.data?.name) ? node.data.name : 'field');
// A form field fills its column (a block, not the element block's flex row).
const fieldBlock = (node, html) => (html ? `<div${id(node)}>${html}</div>` : '');
// The options of a select: the words an author wrote, separated by commas.
const optionList = (text) => [...new Set(String(text ?? '').split(',').map((word) => word.trim()).filter(Boolean))];
const placeholder = (locale, key) => localeText(ELEMENT_PLACEHOLDERS, key, String(locale || 'en'), 'sf-composition');
const defined = (inputs) => Object.fromEntries(Object.entries(inputs).filter(([, value]) => value !== undefined && value !== ''));
// An element stands in a block of its own: the editor selects and the
// utilities reach the block (sf-button's host is display: contents), the
// element draws inside it. The block is a flex row, so an element keeps its
// own width (the prototype's inline button) instead of the column's.
const elementBlock = (node, html) => (html ? `<div class="flex"${id(node)}>${html}</div>` : '');
// The text slot of a printed element, marked as the block's text field, when
// the Document is drawn for editing. With no text the slot shows the word a
// page shows (placeholder), marked as such, so the element keeps its size and
// its word on the canvas (desk return B1: an empty slot drew a 48x16 button).
const withTextSlot = (marks, text, shown, html) => {
  if (!marks.editing || !html) return html;
  const span = text ? `<span slot="text"${marks.field('text')}>${escapeHtml(text)}</span>`
    : `<span slot="text"${marks.field('text')}${marks.placeholder(shown)}>${escapeHtml(shown)}</span>`;
  return html.replace(/(<\/[a-z][a-z0-9-]*>)$/u, `${span}$1`);
};

// The space between the blocks of a section or a container (visual parity,
// 2026-11-04): the prototype's 24 px at the desktop, space-3 of the SIMAI
// Framework ladder (16 px on the phone). The content part is a flex column
// and the blocks stand one gap apart (layout.section 1.4.0, layout.container
// 1.1.0; owner decision C212 (4): lengths only in system steps, space-x/y
// retired for gap-x/y on a flex or grid parent); core.styles clears the
// blocks' own block margins there, as in a grid. A gap the Document sets is
// the rhythm, per screen: the grid set prints it (gap-*), so the rhythm adds
// no second one. Columns make the content a grid, whose gap the grid set
// prints: no rhythm then.
const BLOCK_RHYTHM = 3;
function rhythm(props) {
  if (props.columns !== undefined) return '';
  const gap = props.gap === undefined ? ` gap-y-${BLOCK_RHYTHM}` : '';
  return ` class="flex flex-col${gap}"`;
}

const BUILTIN_RENDERERS = {
  // A page is the document's main landmark; drawn embedded (options.embedded,
  // a host's canvas inside the host's own main) it is a plain element that
  // names the landmark it stands for (simai/ui-source#60).
  'layout.page': ({ node, slots, context }) => (renderEmbedded(context?.options)
    ? `<div data-sf-composition-landmark="main" data-sf-composition-id="${escapeHtml(node.id)}">${slots.default || ''}</div>`
    : `<main data-sf-composition-id="${escapeHtml(node.id)}">${slots.default || ''}</main>`),
  'layout.section': ({ node, slots, manifest }) => {
    // 1.1.0: a section given a width or columns draws the frame and content
    // parts its parameter sets place classes on. 1.2.0: its width defaults to
    // the page container (parameter_defaults), so a section draws them unless
    // the Document sets its width full and gives no columns.
    const props = effectiveProps(node, manifest);
    const framed = (props.width !== undefined && props.width !== 'full') || ['columns', 'gap'].some((key) => props[key] !== undefined);
    const inner = framed ? `<div data-sf-composition-part="frame"><div${rhythm(props)} data-sf-composition-part="content">${slots.default || ''}</div></div>` : (slots.default || '');
    return `<section data-sf-composition-id="${escapeHtml(node.id)}">${inner}</section>`;
  },
  'layout.columns': ({ node, slots, marks = NO_MARKS }) => {
    const columns = Number.isInteger(node.props?.columns) ? ` data-composition-columns="${node.props.columns}"` : '';
    // A grid of one column on the phone unless columns says otherwise; the
    // columns and gap utilities are added from the props (1.1.0). No gap given
    // keeps the type's own gap.
    const gap = node.props?.gap === undefined ? ' gap-4' : '';
    return `<div class="sf-composition-columns grid${gap}" data-sf-composition-id="${escapeHtml(node.id)}"${columns}${marks.slot('columns')}>${(slots.columnsList || []).map((child) => `<div class="sf-composition-column">${child}</div>`).join('')}</div>`;
  },
  // Drawn for editing, the element is the text field itself (block standard F5, E6).
  'content.heading': ({ node, marks = NO_MARKS }) => `<h${node.data.level || 2} data-sf-composition-id="${escapeHtml(node.id)}"${marks.field('content')}>${renderInline(node.data.content)}</h${node.data.level || 2}>`,
  // A paragraph with nothing to read prints nothing on a page (GB31, Larena
  // msg-7ea1bb19; kit 5.0.0): no inline node, or only white space and soft
  // breaks. Drawn for an editor it stays, so it can be typed in.
  'content.paragraph': ({ node, context, marks = NO_MARKS }) => (isBlankInline(node.data.content) && !drawnForEditor(context)
    ? ''
    : `<p data-sf-composition-id="${escapeHtml(node.id)}"${marks.field('content')}>${renderInline(node.data.content)}</p>`),
  'layout.regions': ({ node, slots }) => `<div class="sf-composition-regions" data-sf-composition-id="${escapeHtml(node.id)}"><div class="sf-composition-regions-grid">${slots.regions || ''}</div></div>`,
  'layout.region': ({ node, slots, context }) => {
    const props = node.props;
    // Embedded, the main region is a plain element too: the host's page holds the one main.
    const embeddedMain = props.landmark === 'main' && renderEmbedded(context?.options);
    const element = embeddedMain ? 'div' : REGION_ELEMENTS[props.landmark];
    const landmark = embeddedMain ? ' data-sf-composition-landmark="main"' : '';
    const sticky = props.sticky === true ? ' data-sf-region-sticky=""' : '';
    const label = props.label !== undefined ? ` aria-label="${escapeHtml(props.label)}"` : '';
    return `<${element} class="sf-composition-region" data-sf-composition-id="${escapeHtml(node.id)}" data-sf-region="${escapeHtml(props.name)}" data-sf-region-placement="${escapeHtml(props.placement ?? 'block')}"${landmark}${sticky}${label}>${slots.default || ''}</${element}>`;
  },
  'layout.scope': ({ node, slots, routes }) => `<sf-composition-scope data-sf-composition-id="${escapeHtml(node.id)}" data-sf-routes="${escapeHtml(routesAttribute(routes || []))}">${slots.default || ''}</sf-composition-scope>`,
  'layout.area': ({ node, slots }) => `<div data-sf-composition-area=""${id(node)}>${slots.default || ''}</div>`,
  // The layout and element types of the one block editor (2026-11-04): the
  // block's own element, its parts, and SIMAI Framework utilities only.
  'layout.container': ({ node, slots, manifest }) => `<div${id(node)}><div data-sf-composition-part="frame"><div${rhythm(effectiveProps(node, manifest))} data-sf-composition-part="content">${slots.default || ''}</div></div></div>`,
  // A child that prints nothing (a blank paragraph, an empty file) takes no cell.
  'layout.grid': ({ node, slots }) => `<div${id(node)}><div class="grid" data-sf-composition-part="content">${(slots.defaultList || []).filter(Boolean).map((child) => `<div class="min-w-0">${child}</div>`).join('')}</div></div>`,
  'layout.spacer': ({ node }) => `<div aria-hidden="true"${id(node)}></div>`,
  // Drawn for editing (core.runtime 1.98.0), the label is the button's text
  // field: sf-button's text slot, a span it places in the button as it is,
  // so the label is typed in place. Empty, it shows the page's word marked as
  // a placeholder (data-sf-composition-placeholder); the published page
  // prints the attribute alone.
  'element.button': ({ node, elements, locale, marks = NO_MARKS }) => {
    const props = node.props || {};
    return elementBlock(node, withTextSlot(marks, node.data?.text, placeholder(locale, 'button'), elements.print('sf-button', defined({
      text: node.data?.text || placeholder(locale, 'button'),
      // A button with an address is a link with the button's look (sf-button 1.4.0).
      href: node.data?.href,
      appearance: props.appearance,
      scheme: props.scheme,
      size: props.size,
      icon: props.icon,
      'icon-position': props.icon ? props.icon_position : undefined,
    }))));
  },
  'element.button-icon': ({ node, elements, locale }) => {
    const props = node.props || {};
    return elementBlock(node, elements.print('sf-button-icon', defined({
      icon: props.icon ?? 'favorite',
      'aria-label': node.data?.label || placeholder(locale, 'button'),
      appearance: props.appearance ?? 'tonal',
      scheme: props.scheme,
      size: props.size,
    })));
  },
  'element.badge': ({ node, elements, locale }) => {
    const props = node.props || {};
    return elementBlock(node, elements.print('sf-badge', defined({
      text: node.data?.text || placeholder(locale, 'badge'),
      appearance: props.appearance ?? 'tonal',
      scheme: props.scheme ?? 'primary',
      size: props.size ?? '1/2',
      icon: props.icon,
    })));
  },
  'element.icon': ({ node, elements }) => {
    const props = node.props || {};
    return elementBlock(node, elements.print('sf-icon', defined({ icon: props.icon ?? 'star', size: props.size ?? '2', label: node.data?.label })));
  },
  // Forms (2026-11-04): a <form> around its fields, its blocks one rhythm
  // apart; each field one Smart element printed from its inputs.
  'form.form': ({ node, slots }) => {
    const action = node.data?.action ? ` action="${escapeHtml(node.data.action)}"` : '';
    return `<form class="grid gap-4" method="${node.props?.method === 'get' ? 'get' : 'post'}"${action}${id(node)}>${slots.default || ''}</form>`;
  },
  'form.input': ({ node, elements, locale }) => {
    const props = node.props || {};
    return fieldBlock(node, elements.print('sf-input', defined({
      label: fieldLabel(node, locale),
      placeholder: node.data?.placeholder,
      hint: node.data?.hint,
      name: node.data?.name,
      'input-type': props.input_type,
      autocomplete: { email: 'email', tel: 'tel', url: 'url' }[props.input_type],
      required: props.required === true || undefined,
      size: props.size,
    })));
  },
  'form.textarea': ({ node, elements, locale }) => {
    const props = node.props || {};
    return fieldBlock(node, elements.print('sf-input-textarea', defined({
      label: fieldLabel(node, locale),
      placeholder: node.data?.placeholder,
      hint: node.data?.hint,
      name: node.data?.name,
      rows: props.rows,
      required: props.required === true || undefined,
      size: props.size,
    })));
  },
  'form.checkbox': ({ node, elements, locale }) => {
    const props = node.props || {};
    return fieldBlock(node, elements.print('sf-checkbox', defined({
      label: fieldLabel(node, locale),
      description: node.data?.hint,
      name: node.data?.name,
      checked: props.checked === true || undefined,
      size: props.size,
    })));
  },
  'form.switch': ({ node, elements, locale }) => {
    const props = node.props || {};
    return fieldBlock(node, elements.print('sf-switch', defined({
      label: fieldLabel(node, locale),
      description: node.data?.hint,
      name: node.data?.name,
      checked: props.checked === true || undefined,
      size: props.size,
    })));
  },
  'form.select': ({ node, elements, locale }) => {
    const props = node.props || {};
    const options = optionList(node.data?.options);
    return fieldBlock(node, elements.print('sf-dropdown', defined({
      label: fieldLabel(node, locale),
      placeholder: node.data?.placeholder,
      name: node.data?.name,
      options: JSON.stringify(options.length ? options : [placeholder(locale, 'option')]),
      required: props.required === true || undefined,
      size: props.size,
    })));
  },
  'form.button-submit': ({ node, elements, locale }) => {
    const props = node.props || {};
    return elementBlock(node, elements.print('sf-button', defined({
      text: node.data?.text || placeholder(locale, 'send'),
      'native-type': 'submit',
      appearance: props.appearance,
      size: props.size,
    })));
  },
  'content.document': ({ node, slots }) => `<article${id(node)}>${node.data?.title ? `<h1>${escapeHtml(node.data.title)}</h1>` : ''}${slots.default || ''}</article>`,
  'content.list': ({ node, slots, marks = NO_MARKS }) => {
    const ordered = node.props?.ordered === true;
    const start = ordered && Number.isInteger(node.props?.start) && node.props.start !== 1 ? ` start="${node.props.start}"` : '';
    return `<${ordered ? 'ol' : 'ul'}${start}${id(node)}${marks.slot('items')}>${slots.items || ''}</${ordered ? 'ol' : 'ul'}>`;
  },
  // Drawn for editing, the item's text and its place (a nested list, more
  // paragraphs) each stand in an element of their own, so both are marked.
  'content.list-item': ({ node, slots, marks = NO_MARKS }) => (marks.editing
    ? `<li${id(node)}><span${marks.field('content')}>${renderInline(node.data.content)}</span><div${marks.slot('default')}>${slots.default || ''}</div></li>`
    : `<li${id(node)}>${renderInline(node.data.content)}${slots.default || ''}</li>`),
  'content.quote': ({ node, slots }) => `<blockquote${id(node)}>${slots.default || ''}</blockquote>`,
  'content.code': ({ node, marks = NO_MARKS }) => renderCode(node, marks),
  'content.divider': ({ node }) => `<hr class="sf-divider sf-divider-horizontal"${id(node)}>`,
  // A page break (contract edition 1.1) is for the paged outputs: the screen
  // keeps an empty, hidden mark where it stands.
  'content.page-break': ({ node }) => `<div data-sf-page-break="" aria-hidden="true" hidden${id(node)}></div>`,
  'content.signatures': ({ node }) => renderSignatures(node),
  'content.table': ({ node, marks = NO_MARKS }) => renderTable(node, marks),
  'content.figure': ({ node }) => {
    const fit = node.props?.fit === 'contain' ? ' sf-figure--contain' : '';
    const caption = Array.isArray(node.data.caption) ? `<figcaption class="sf-figure-caption">${renderInline(node.data.caption)}</figcaption>` : '';
    return `<figure class="sf-figure${ratioClass(node.props?.ratio)}${fit}"${id(node)}><div class="sf-figure-media">${renderImage(node.data)}</div>${caption}</figure>`;
  },
  // Drawn for editing (core.runtime 1.98.0), the title is the note's name
  // field, drawn empty too so it can be typed in place, and the text part
  // holds its place.
  'content.alert': ({ node, slots, marks = NO_MARKS }) => {
    const status = node.props?.status ?? 'neutral';
    const appearance = node.props?.appearance ?? 'default';
    const title = Array.isArray(node.data?.title) || marks.editing ? `<div class="sf-alert-text"${marks.field('title')}>${renderInline(node.data?.title)}</div>` : '';
    const body = slots.default || marks.editing ? `<div class="sf-alert-supporting-text"${marks.slot('default')}>${slots.default || ''}</div>` : '';
    return `<div class="sf-alert sf-alert--${status} sf-alert--${appearance} flex items-start"${id(node)}><i class="sf-icon" aria-hidden="true">${ALERT_ICONS[status]}</i><div class="sf-alert-wrap flex flex-col flex-1"><div class="sf-alert-content flex flex-col flex-1">${title}${body}</div></div></div>`;
  },
  // Native details: it opens and closes with no script.
  // Drawn for editing (core.runtime 1.98.0), the summary is the name field
  // and the answer part holds its place.
  'content.details': ({ node, slots, marks = NO_MARKS }) => {
    const lines = node.props?.layout === 'lines';
    const frame = lines ? 'border-bottom-1 border-bottom-solid border-outline-variant p-y-1' : 'bg-surface-page border-1 border-solid border-outline-variant radius-2 p-2';
    return `<details class="${frame}"${id(node)}${node.props?.open === true ? ' open' : ''}><summary class="weight-medium cursor-pointer"${marks.field('summary')}>${renderInline(node.data.summary)}</summary><div class="p-top-1"${marks.slot('default')}>${slots.default || ''}</div></details>`;
  },
  'content.tabs': ({ node, slots, marks = NO_MARKS }) => renderTabs(node, slots, marks),
  // A tab is drawn by its tabs: the panel is theirs, the content its own.
  'content.tab': ({ slots }) => slots.default || '',
  'content.steps': ({ node, slots, marks = NO_MARKS }) => renderSteps(node, slots, marks),
  // A step is drawn by its steps: the item is theirs, title and content its own.
  // Drawn for editing (core.runtime 1.98.0), the title is the step's name
  // field, drawn empty too so it can be typed in place.
  'content.step': ({ node, slots, marks = NO_MARKS }) => {
    const title = Array.isArray(node.data?.title) || marks.editing ? `<div class="sf-procedure-title"${marks.field('title')}>${renderInline(node.data?.title)}</div>` : '';
    return `${title}<div class="sf-procedure-content"${marks.slot('default')}>${slots.default || ''}</div>`;
  },
  'content.grid': ({ node, slots }) => {
    const columns = GRID_COLUMNS[node.props?.columns ?? 3];
    const gap = Number.isInteger(node.props?.gap) ? node.props.gap : 2;
    // A child that prints nothing (a blank paragraph, an empty file) takes no cell.
    return `<div class="grid ${columns} gap-${gap}"${id(node)}>${(slots.defaultList || []).filter(Boolean).map((child) => `<div class="min-w-0">${child}</div>`).join('')}</div>`;
  },
  // Drawn for editing (core.runtime 1.98.0), the card's head title is its
  // name field, drawn empty too, and the card's element is its place.
  'content.card': ({ node, slots, marks = NO_MARKS }) => `<div class="sf-card${node.props?.variant === 'plain' ? ' sf-card--plain' : ''}"${id(node)}${marks.slot('default')}>${renderCardHeader(node, marks)}${slots.default || ''}</div>`,
  'content.media': ({ node, slots }) => renderMedia(node, slots),
  'content.file': ({ node, locale }) => renderFile(node, locale),
  // Cleaned at render by the html@1 subset's one rule: no script, no style, no
  // attribute but a safe href survives.
  'content.html': ({ node }) => `<div${id(node)}>${sanitizeRichText(node.data.markup)}</div>`,
  'content.outlet': ({ node, outlet }) => `<div data-sf-outlet=""${id(node)}>${outlet || ''}</div>`,
  // Nothing on a public page; an editor (unknown: 'placeholder') draws the
  // inert placeholder.
  'content.foreign': ({ node, context }) => (context?.options?.unknown === 'placeholder' ? foreignPlaceholder(node) : foreignText(node)),
};

// context.resolveSource(src, {node}) → address: a host that keeps pictures
// itself names them in content.figure and content.media (media:<id>) and gives
// the address to draw at render, which may be a blob: address of the page's
// origin (simai/ui-source#71). The address is held to the Document's URL rule
// with that one addition; one that fails it draws nothing and is reported.
const HOST_SOURCE_TYPES = new Set(['content.figure', 'content.media']);
// context.media(ref, {node, field}) → address (simai.document-port media
// references, 2026-11-27): a host that stores media:<id> in a picture's src
// or a file's href gives the address to draw at render, here or on a server
// (toHTML). It is asked before the URL check, and its answer is held to the
// Document's URL rule (a blob: address of the page's origin too). Without it,
// or when it knows no address (no string), the block draws its placeholder
// and render reports media_unresolved; the page is drawn all the same.
const MEDIA_FIELDS = Object.freeze({ 'content.figure': 'src', 'content.media': 'src', 'content.file': 'href' });

// The block drawn for a media reference no address was given for: the
// figure's empty media box (component.figure's placeholder, the container
// fill) at the block's ratio, 16:9 when it has none, so the page keeps the
// picture's place; a file's row with its name and no link.
function unresolvedMedia(node, slots, context) {
  const reference = ` data-sf-media-unresolved="${escapeHtml(node.data[MEDIA_FIELDS[node.type]])}"`;
  if (node.type === 'content.file') {
    // No address, so no name from one: the label, never the reference, which
    // is the host's key and no word for a reader (ui-editor 1.12.0 usability
    // pass: an empty file printed «media:unfilled»). Without a label there is
    // nothing to show, so a published page prints nothing, as a blank
    // paragraph does (owner 2026-12-11, «Empty table cell stays blank»;
    // coordinator 2026-12-12, desk R1/R2): no element, so it is no flow child
    // the first/last-child margin reset could meet and no grid cell. render
    // still reports media_unresolved with the reference. Drawn for an editor
    // it keeps the row with its icon and an empty name, to say what to fill.
    const name = node.data.label || '';
    if (!name && !drawnForEditor(context)) return '';
    return `<span class="sf-download-file" aria-disabled="true"${reference}${id(node)}><span class="sf-download-file__body sf-download-file-wrap"><span class="sf-download-file__main sf-download-file-container"><i class="sf-download-file__icon sf-icon" aria-hidden="true">${fileIcon(node.data.mime)}</i><span class="sf-download-file__name sf-download-file-file-name">${escapeHtml(name)}</span></span></span></span>`;
  }
  const alt = typeof node.data.alt === 'string' && node.data.alt ? ` role="img" aria-label="${escapeHtml(node.data.alt)}"` : ' aria-hidden="true"';
  const ratio = node.props?.ratio && node.props.ratio !== 'auto' ? node.props.ratio : '16/9';
  if (node.type === 'content.media') {
    const figure = `<figure class="sf-figure${ratioClass(ratio)}"${reference}><div class="sf-figure-media"${alt}></div></figure>`;
    const text = `<div class="min-w-0">${slots.default || ''}</div>`;
    const parts = node.props?.side === 'left' ? figure + text : text + figure;
    return `<div class="grid grid-col-1 md:grid-col-2 gap-3 items-cross-center"${id(node)}>${parts}</div>`;
  }
  const caption = Array.isArray(node.data.caption) ? `<figcaption class="sf-figure-caption">${renderInline(node.data.caption)}</figcaption>` : '';
  return `<figure class="sf-figure${ratioClass(ratio)}"${reference}${id(node)}><div class="sf-figure-media"${alt}></div>${caption}</figure>`;
}

export async function render(document, context = {}) {
  return located(await renderDocument(document, context), document);
}

async function renderDocument(document, context = {}) {
  const registry = normalizeRegistry(context.registry);
  renderEmbedded(context.options);
  const editing = renderEditing(context.options);
  const marks = markWriter(editing);
  const editors = editing ? editorManifestIndex(context.options?.editorManifests) : null;
  const resolveSource = typeof context.resolveSource === 'function' ? context.resolveSource : null;
  const resolveMedia = typeof context.media === 'function' ? context.media : null;
  const normalized = await normalize(document, registry, { ...(context.options || {}), ...(resolveSource ? { resolveSource } : {}) });
  if (!normalized.document) return { html: '', assets: [], hydration: [], diagnostics: normalized.diagnostics, digest: null };
  const diagnostics = [];
  // A foreign block whose hash does not match is kept and not drawn: what
  // drawing found, so a diagnostic of the render (F2.2).
  const mismatched = new Set((normalized.notices || []).filter(({ code }) => code === 'foreign_hash_mismatch').map((entry) => entry.id));
  diagnostics.push(...(normalized.notices || []).filter(({ code }) => code === 'foreign_hash_mismatch').map(({ id: _id, ...entry }) => entry));
  const notices = [...(normalized.notices || [])].filter((entry) => !entry.code.startsWith('modifier') && entry.code !== 'foreign_hash_mismatch');
  const hydration = [];
  const routes = resolveRoutes(normalized.document.root, registry, normalizePorts(context.options?.ports), []);
  // The data of the blocks that declare it, resolved before drawing (data.mjs).
  const data = await resolveData(normalized.document.root, registry, context, validateJsonSchema);
  diagnostics.push(...data.diagnostics);
  // The page's content for a layout's content.outlet: a structured-content
  // Document, rendered with the same registry; its assets and diagnostics
  // join the layout's.
  let outlet = '';
  const outletAssets = [];
  if (context.content !== undefined) {
    if (context.content?.profile !== 'structured-content') {
      diagnostics.push({ code: 'outlet_content_invalid', pointer: '', path: '$.content', message: 'The page content must be a structured-content Document', in: 'content' });
    } else {
      const { content, ...rest } = context;
      const page = await render(content, rest);
      outlet = page.html;
      outletAssets.push(...page.assets);
      hydration.push(...page.hydration);
      // Edition 1.2: the pointer stays in the content Document, marked in: content.
      diagnostics.push(...page.diagnostics.map((entry) => ({ ...entry, path: `$.content${entry.path.startsWith('$') ? entry.path.slice(1) : `:${entry.path}`}`, in: 'content' })));
    }
  }
  // `inside`: an ancestor already stands in a centred container (its frame
  // part prints `container`). A frame inside one takes container-flush, so a
  // container in a section has no second gutter; a breakout leaves the
  // container and its own frame keeps the gutter (2026-11-04).
  const renderNode = async (given, depth = 0, inside = false) => {
    let node = given;
    let unresolved = false;
    const mediaField = MEDIA_FIELDS[node.type];
    if (mediaField && isMediaReference(node.data?.[mediaField]) && (resolveMedia || !(resolveSource && HOST_SOURCE_TYPES.has(node.type)))) {
      const reference = node.data[mediaField];
      const address = resolveMedia ? await resolveMedia(reference, { node, field: mediaField }) : undefined;
      if (typeof address !== 'string' || !address) {
        diagnostics.push(diagnostic('media_unresolved', `node:${node.id}.data.${mediaField}`, resolveMedia ? `The host gave no address for ${reference}` : `A media reference is drawn from an address the render option media(ref) gives`, { reference }));
        unresolved = true;
      } else if (!(validUrl(address) || hostBlobUrl(address))) {
        diagnostics.push(diagnostic('unsafe_url', `node:${node.id}.data.${mediaField}`, mediaField === 'src' ? 'The resolved image source is not allowed' : 'The resolved file address is not allowed'));
        return '';
      } else {
        node = { ...node, data: { ...node.data, [mediaField]: address } };
      }
    } else if (resolveSource && HOST_SOURCE_TYPES.has(node.type) && typeof node.data?.src === 'string') {
      const address = await resolveSource(node.data.src, { node });
      if (typeof address !== 'string' || !(validUrl(address) || hostBlobUrl(address))) {
        diagnostics.push(diagnostic('unsafe_url', `node:${node.id}.data.src`, 'The resolved image source is not allowed'));
        return '';
      }
      node = { ...node, data: { ...node.data, src: address } };
    }
    // The signature and seal pictures (contract edition 1.1) follow the media
    // rule of a figure: a media reference is resolved by the host or kept as
    // an unresolved place, and reported; the block is drawn all the same.
    if (node.type === 'content.signatures' && Array.isArray(node.data?.parties)) {
      const parties = [];
      for (const [index, party] of node.data.parties.entries()) {
        const next = isPlainObject(party) ? { ...party } : party;
        for (const key of SIGNATURE_PICTURES) {
          const reference = next?.[key]?.src;
          if (!isMediaReference(reference)) continue;
          const at = `node:${node.id}.data.parties[${index}].${key}.src`;
          const address = resolveMedia ? await resolveMedia(reference, { node, field: `parties[${index}].${key}.src` }) : undefined;
          if (typeof address !== 'string' || !address) {
            diagnostics.push(diagnostic('media_unresolved', at, resolveMedia ? `The host gave no address for ${reference}` : `A media reference is drawn from an address the render option media(ref) gives`, { reference }));
            next[key] = { ...next[key], unresolved: true };
          } else if (!(validUrl(address) || hostBlobUrl(address))) {
            diagnostics.push(diagnostic('unsafe_url', at, 'The resolved image source is not allowed'));
            delete next[key];
          } else next[key] = { ...next[key], src: address };
        }
        parties.push(next);
      }
      node = { ...node, data: { ...node.data, parties } };
    }
    const manifest = registry.types.get(node.type);
    // Only reached under unknown: 'placeholder' (validate's notice says
    // which node); normalize refused the Document otherwise.
    if (!manifest) return unknownPlaceholder(node);
    if (node.type === 'content.foreign' && mismatched.has(node.id)) return '';
    // C75 (owner 2026-11-11): a preserved block is kept, never dropped. An
    // editor (unknown: 'placeholder') shows its plate; a public page draws
    // nothing and the build is told, one notice per block.
    if (node.type === 'content.foreign' && context.options?.unknown !== 'placeholder') {
      // content.foreign 1.1.0: a block with its plain text draws the text, reported.
      if (hasForeignText(node)) notices.push(diagnostic('form_normalized', `node:${node.id}.data.text`, `A preserved ${node.data.source} block is drawn as its plain text`, { source: node.data.source }));
      else notices.push(diagnostic('preserved_not_shown', `node:${node.id}`, `A preserved ${node.data.source} block is kept in the Document and not drawn on the page`, { source: node.data.source }));
    }
    // A site block draws its type's current tree with the instance's values
    // and texts (composed.mjs); the instance stays one node of the Document.
    if (isComposed(manifest)) {
      if (depth >= MAX_COMPOSED_DEPTH) return '';
      const expanded = expandComposed(node, manifest);
      const inner = await resolveData(expanded, registry, context, validateJsonSchema);
      for (const [id, entry] of inner.byNode) data.byNode.set(id, entry);
      data.links.push(...inner.links);
      diagnostics.push(...inner.diagnostics);
      return renderNode(expanded, depth + 1, inside);
    }
    const byPart = utilityPartClasses(node, manifest);
    const ownFrame = (byPart.frame || []).includes('container');
    const outer = inside && !(byPart[''] || []).includes('container-breakout');
    if (outer && ownFrame) byPart.frame.push('container-flush');
    const slots = {};
    for (const [name, children] of Object.entries(node.slots || {})) {
      const rendered = [];
      for (const child of children) rendered.push(await renderNode(child, depth, outer || ownFrame));
      slots[name] = rendered.join('');
      slots[`${name}List`] = rendered;
    }
    const resolvedBindings = {};
    let bindingStates;
    if (takesData(manifest)) {
      const entry = data.byNode.get(node.id) || { values: {}, states: {} };
      Object.assign(resolvedBindings, entry.values);
      bindingStates = entry.states;
    } else {
      for (const binding of node.bindings || []) {
        if (context.resolveBinding) resolvedBindings[binding.target] = await context.resolveBinding(binding, { document: normalized.document, node });
      }
    }
    // Layout parameters and the block's own modifiers become SIMAI Framework
    // utilities on the block's element (utilities.mjs).
    const own = modifierNotices(node, { rules: context.options?.utilityRules });
    notices.push(...own.notices);
    const utilities = [...new Set([...(byPart[''] || []), ...modifierUtilities(node, manifest), ...own.kept])];
    let renderer = unresolved
      ? ({ node: current, slots: currentSlots }) => unresolvedMedia(current, currentSlots, context)
      : registry.renderers.get(manifest.renderer.name) || BUILTIN_RENDERERS[manifest.renderer.name];
    if (!renderer && manifest.renderer.kind === 'custom-element' && manifest.renderer.name) {
      renderer = ({ node: current, slots: currentSlots, endpoint }) => {
        const endpointAttribute = endpoint ? ` data-sf-endpoint="${escapeHtml(endpoint)}"` : '';
        const attributes = Object.entries(current.props || {}).map(([key, value]) => ` ${escapeHtml(key)}="${escapeHtml(value)}"`).join('') + endpointAttribute;
        hydration.push({ id: current.id, type: current.type, element: manifest.renderer.name });
        return `<${manifest.renderer.name}${attributes}>${Object.values(currentSlots).filter((value) => typeof value === 'string').join('')}</${manifest.renderer.name}>`;
      };
    }
    if (!renderer) {
      diagnostics.push(diagnostic('renderer_unavailable', `node:${node.id}`, `Renderer ${manifest.renderer.name} is unavailable`));
      return '';
    }
    if (node.type === 'layout.scope') hydration.push({ id: node.id, type: node.type, element: 'sf-composition-scope' });
    // The smart elements a block may print, held to their manifests (elements.mjs).
    const elements = {
      print: (name, inputs) => {
        const printed = printElementWith(name, inputs, validateJsonSchema, `node:${node.id}`);
        diagnostics.push(...printed.diagnostics);
        return printed.html;
      },
    };
    // Inside a site block's tree (depth > 0) nothing is marked: its texts are
    // the instance's (data.texts), not fields of the Document's nodes.
    const html = await renderer({ node, slots, context, elements, marks: depth > 0 ? NO_MARKS : marks, resolvedBindings, ...(bindingStates ? { bindingStates } : {}), utilities, manifest, routes: routes.get(node.id), endpoint: endpointName(node), outlet: node.type === 'content.outlet' ? outlet : undefined, locale: normalized.document.locale ?? 'en' });
    let drawn = withClasses(html, node.id, utilities);
    // A text drawn as a picture of itself (a formula, a diagram) that the
    // renderer did not mark is marked on the block's element: an editor edits
    // its source beside the drawing (block standard, F3).
    if (editing && depth === 0) {
      for (const field of inPlaceFields(editors, manifest)) {
        if (field.constraints?.view === 'drawn' && !String(drawn).includes(`${MARK_ATTRIBUTES.field}="${escapeHtml(field.target)}"`)) drawn = withNodeAttribute(drawn, node.id, MARK_ATTRIBUTES.field, field.target);
      }
    }
    // A parameter that reaches an inner element (a set's part): the renderer
    // marks it data-sf-composition-part; classes for a part it did not draw
    // are reported, never placed elsewhere.
    for (const [part, classes] of Object.entries(byPart)) {
      if (part === '' || !classes.length) continue;
      const placed = withPartClasses(drawn, node.id, part, classes);
      if (placed.found) drawn = placed.html;
      else notices.push(diagnostic('utility_part_missing', `node:${node.id}`, `${node.type} draws no ${part} part; ${classes.join(' ')} is left out`, { part }));
    }
    return drawn;
  };
  const html = await renderNode(normalized.document.root);
  const assets = outletAssets.length ? [...new Set([...normalized.dependencies.assets, ...outletAssets])].sort() : normalized.dependencies.assets;
  return {
    html,
    assets,
    hydration,
    diagnostics,
    digest: normalized.digest,
    ...(notices.length ? { notices } : {}),
    ...(data.links.length ? { runtime: data.links } : {}),
  };
}

// ------------------------------------------- media hand-off (edition 1.2)

// A server export gets the pictures with the Document, never from the
// network: {composition, media, assets} (contract
// composition-media-handoff.v1.schema.json). media is keyed by a media
// reference (media:<id>) or by an address the Document holds, each entry
// {href} (an address by the URL rule) or {base64, mime?, width?, height?,
// sha256?}; assets is keyed by node id (a diagram, a formula, an SVG's
// raster), each a {base64, ...} entry. A picture is {bytes, mime, width?,
// height?, sha256?}; its type is read from its bytes (PNG or JPEG) whatever
// mime says, and anything else is no picture (an SVG asks for an asset).
const HANDOFF_MAX_PICTURES = 100;
const HANDOFF_MAX_BASE64 = 14_000_000;
const PICTURE_SIGNATURES = [['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]], ['image/jpeg', [0xff, 0xd8, 0xff]]];

function handoffBytes(base64) {
  if (typeof base64 !== 'string' || !base64 || base64.length > HANDOFF_MAX_BASE64 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(base64) || base64.length % 4 !== 0) return null;
  try {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

function handoffPicture(entry) {
  if (!isPlainObject(entry)) return null;
  const bytes = handoffBytes(entry.base64);
  if (!bytes) return null;
  const found = PICTURE_SIGNATURES.find(([, magic]) => magic.every((byte, index) => bytes[index] === byte));
  if (!found) return null;
  const size = (key) => (Number.isInteger(entry[key]) && entry[key] > 0 ? { [key]: entry[key] } : {});
  return { bytes, mime: found[0], ...size('width'), ...size('height'), ...(typeof entry.sha256 === 'string' ? { sha256: entry.sha256 } : {}) };
}

/**
 * The host hooks of a media hand-off {composition, media, assets}:
 * {media(source, {node, field}), asset(node)}, for render, toMarkdown and
 * the paged converters. media gives the address of an {href} entry and the
 * picture of a {base64} entry (render and Markdown draw only an address, so
 * a picture there stays media_unresolved); asset gives a node's picture.
 * Whatever the hand-off does not hold is null: nothing is fetched.
 */
export function hooksFromHandoff(handoff) {
  if (!isPlainObject(handoff) || !isPlainObject(handoff.composition)) throw new TypeError('composition_handoff_invalid: a hand-off is {composition, media?, assets?}');
  const media = handoff.media === undefined ? {} : handoff.media;
  const assets = handoff.assets === undefined ? {} : handoff.assets;
  if (!isPlainObject(media) || !isPlainObject(assets)) throw new TypeError('composition_handoff_invalid: media and assets are objects');
  if (Object.keys(media).length + Object.keys(assets).length > HANDOFF_MAX_PICTURES) throw new TypeError(`composition_handoff_invalid: at most ${HANDOFF_MAX_PICTURES} entries`);
  const pictures = new Map();
  const picture = (table, key) => {
    if (typeof key !== 'string' || !Object.hasOwn(table, key)) return null;
    if (!pictures.has(table)) pictures.set(table, new Map());
    const cache = pictures.get(table);
    if (!cache.has(key)) cache.set(key, handoffPicture(table[key]));
    return cache.get(key);
  };
  return Object.freeze({
    media(source) {
      if (typeof source !== 'string' || !Object.hasOwn(media, source)) return null;
      const entry = media[source];
      if (isPlainObject(entry) && typeof entry.href === 'string') return entry.base64 === undefined && validUrl(entry.href) ? entry.href : null;
      return picture(media, source);
    },
    asset(node) {
      return picture(assets, typeof node === 'string' ? node : node?.id);
    },
  });
}

// ------------------------------------------------- one block editor (2026-11-03)

const fits = (value, schema) => {
  const problems = [];
  const responsive = isResponsive(schema) && isBreakpointValue(value);
  if (responsive) for (const entry of Object.values(value)) validateJsonSchema(entry, valueSchema(schema), '$', problems);
  else validateJsonSchema(value, schema, '$', problems);
  return problems.length === 0;
};

/**
 * The problems of a type manifest's additive fields (catalogue, variants,
 * slot words and groups, layout utilities, data bindings, runtime states, a
 * site block's tree): {valid, diagnostics}. Each variant is made into a node
 * and validated as a Document of the type's first profile.
 */
export function validateTypeManifest(manifest, registry = undefined, options = {}) {
  const diagnostics = [];
  if (!isPlainObject(manifest) || !isSchema(manifest, 'simai.composition.type-manifest', 1)) return { valid: false, diagnostics: [diagnostic('composition_manifest_invalid', '$', 'A type manifest is simai.composition.type-manifest with schema_version 1')] };
  diagnostics.push(...validateCatalogueFields(manifest));
  diagnostics.push(...validateParameterSets(manifest));
  diagnostics.push(...validateParameterDefaults(manifest, fits));
  diagnostics.push(...validateModifierUtilities(manifest));
  diagnostics.push(...validateUtilityDeclarations(expandParameterSets(manifest)));
  diagnostics.push(...validateDataDeclarations(manifest, options.shapes));
  diagnostics.push(...validatePlaces(manifest));
  // In-place actions (type manifest schema 1.8.0): the shape of items and
  // run, then the name and kind fields they name, read from the parts'
  // editor manifests (the SIMAI Framework's and options.editorManifests).
  const itemShapes = validateItemDeclarations(manifest);
  diagnostics.push(...itemShapes);
  let resolved = normalizeRegistry(registry);
  if (resolved.types.get(manifest.type) !== manifest) {
    const others = [...resolved.types.values()].filter((entry) => entry.type !== manifest.type);
    resolved = { types: new Map([...others, expandParameterSets(manifest)].map((entry) => [entry.type, entry])), renderers: resolved.renderers };
  }
  if (!itemShapes.length) {
    const editors = editorManifestIndex(options.editorManifests);
    const fieldsOf = (type) => {
      const part = type === manifest.type ? manifest : resolved.types.get(type);
      return part ? editors.get(`${part.type}@${part.version}`)?.fields ?? null : null;
    };
    diagnostics.push(...validateItemFields(manifest, fieldsOf));
  }
  if (isComposed(manifest)) {
    const again = defineComposed({ ...manifest, root: manifest.composed.root }, resolved, (document, current) => checkDocument(document, current, options));
    diagnostics.push(...again.diagnostics.map((entry) => ({ ...entry, path: entry.path.startsWith('$.root') ? `$.composed${entry.path.slice(1)}` : entry.path })));
    if (again.manifest && stableStringify(again.manifest.props_schema) !== stableStringify(manifest.props_schema)) diagnostics.push(diagnostic('composed_schema_drift', '$.props_schema', 'The exposed parameters do not match the tree: make the manifest with defineComposedType'));
    if (manifest.renderer?.kind !== 'builtin' || manifest.renderer?.name !== 'composed') diagnostics.push(diagnostic('composed_renderer_invalid', '$.renderer', 'A site block is drawn by the builtin renderer composed'));
  } else if (manifest.exposed !== undefined) diagnostics.push(diagnostic('composed_exposed_without_tree', '$.exposed', 'Only a site block (composed) exposes parameters'));
  if (Array.isArray(manifest.variants) && !diagnostics.some((entry) => entry.code.startsWith('variant'))) {
    for (const variant of manifest.variants) {
      const node = instantiateVariant(manifest, variant.id, { id: `variant-${variant.id}` });
      const checked = checkDocument({ ...schemaFields('simai.composition.document', 1), id: 'variant-probe', profile: manifest.profiles[0], root: node }, resolved, options);
      diagnostics.push(...checked.diagnostics.map((entry) => ({ ...entry, path: `$.variants.${variant.id}${entry.path.replace(/^\$\.root/u, '')}` })));
    }
  }
  // Pointers into the manifest, from the path (edition 1.2).
  return { valid: diagnostics.length === 0, diagnostics: withPointers(diagnostics) };
}

// presentation.modifier_utilities (type manifest 1.5.0, G-39 2026-11-04): the
// SIMAI Framework classes a declared modifier prints on the block's element. A
// modifier with no entry prints nothing, as before.
const MODIFIER_CLASS = /^[a-z0-9][a-z0-9:/_.-]{0,99}$/u;
function modifierUtilities(node, manifest) {
  const table = manifest?.presentation?.modifier_utilities;
  if (!isPlainObject(table) || !Array.isArray(node?.presentation?.modifiers)) return [];
  return node.presentation.modifiers.flatMap((modifier) => (Array.isArray(table[modifier]) ? table[modifier] : []));
}
function validateModifierUtilities(manifest) {
  const table = manifest?.presentation?.modifier_utilities;
  if (table === undefined) return [];
  if (!isPlainObject(table)) return [diagnostic('modifier_utilities_invalid', '$.presentation.modifier_utilities', 'Modifier utilities are an object of class lists')];
  const declared = manifest.presentation.modifiers || [];
  const diagnostics = [];
  for (const [modifier, classes] of Object.entries(table)) {
    if (!declared.includes(modifier)) diagnostics.push(diagnostic('modifier_utilities_unknown', `$.presentation.modifier_utilities.${modifier}`, `Modifier ${modifier} is not declared`));
    if (!Array.isArray(classes) || !classes.every((value) => typeof value === 'string' && MODIFIER_CLASS.test(value))) diagnostics.push(diagnostic('modifier_utilities_invalid', `$.presentation.modifier_utilities.${modifier}`, 'A modifier prints a list of classes'));
  }
  return diagnostics;
}

/** A site block's type manifest from what the block builder saved (composed.mjs). */
export function defineComposedType(definition, registry = undefined, options = {}) {
  return located(defineComposed(definition, normalizeRegistry(registry), (document, current) => checkDocument(document, current, options)));
}

/**
 * A site block's parameter form: its exposed list with the target types'
 * editor fields (composed.mjs composedEditorManifest). With an instance it
 * also projects the instance's values, as projectEditorFields does for a type
 * of code: {manifest, origins, fields, diagnostics, valid}.
 */
export function composedEditorFields(manifest, instance = undefined, options = {}) {
  const registry = normalizeRegistry(options.registry);
  const editors = [...BUILTIN_EDITOR_MANIFESTS, ...(options.editorManifests || [])];
  const made = composedEditorManifestWith(manifest, registry, editors);
  if (!made.manifest) return { valid: false, manifest: null, origins: {}, fields: [], diagnostics: made.diagnostics };
  const projected = projectEditorFields(made.manifest, manifest, instance || { id: '', type: manifest.type }, options);
  const diagnostics = [...made.diagnostics, ...projected.diagnostics];
  return { valid: diagnostics.length === 0, manifest: made.manifest, origins: made.origins, fields: projected.fields, diagnostics };
}

/** Every instance of a site block moved to its type's current version; what the new version no longer has is reported. */
export function upgradeComposed(document, registry = undefined) {
  return upgradeComposedWith(document, normalizeRegistry(registry), fits);
}

/** The markup of a smart element a block prints, from its manifest inputs: {html, diagnostics} (elements.mjs). */
/**
 * The block standard's check of a drawing made for editing (F3/F4): render
 * the Document with options.editing, then read its marks against the fields
 * and places its types declare. {valid, diagnostics, warnings}; the codes are
 * in block-standard.mjs (checkMarks). options.editorManifests: a host's
 * editor manifests besides the SIMAI Framework's.
 */
export function checkMarks(html, document, registry = undefined, options = {}) {
  const resolved = normalizeRegistry(registry);
  const editors = editorManifestIndex(options.editorManifests);
  return readMarks(html, {
    document,
    manifestFor: (node) => resolved.types.get(node.type),
    fieldsFor: (node) => inPlaceFields(editors, resolved.types.get(node.type)),
    // Inline content is compared as the text the SIMAI Framework draws of it.
    inlineText: (content) => textOf(readMarkup(renderInline(content)).root),
  });
}

export function printElement(name, inputs = {}) {
  return printElementWith(name, inputs, validateJsonSchema);
}

/** The problems of the smart elements in HTML a renderer wrote: attributes their manifests do not take (elements.mjs). */
export function checkPrintedElements(html) {
  return checkPrintedElementsWith(html, validateJsonSchema);
}

/** The problems of a host's answer to one source-port request. */
export function checkSourceAnswer(request, answer, options = {}) {
  return checkSourceAnswerWith(request, answer, { ...options, check: validateJsonSchema });
}

/**
 * The source port over a host's three functions {sources(shape),
 * fields(source), preview(binding, {settings, shape})}: each answer is checked
 * before an editor reads it. resolveBinding draws the editor's preview through
 * the port: render(document, {resolveBinding: port.resolveBinding, preview: true}).
 */
export function createSourcePort(host, options = {}) {
  if (!host || ['sources', 'fields', 'preview'].some((name) => typeof host[name] !== 'function')) throw new TypeError('composition_source_port_incomplete');
  const answered = async (request, answer, extra = {}) => {
    const problems = checkSourceAnswer(request, answer, { ...options, ...extra });
    if (problems.length) {
      const error = new TypeError(`composition_source_answer_invalid:${request}`);
      error.diagnostics = problems;
      throw error;
    }
    return answer;
  };
  return Object.freeze({
    sources: async (shape) => answered('sources', await host.sources(shape)),
    fields: async (source) => answered('fields', await host.fields(source)),
    preview: async (binding, { settings = {}, shape } = {}) => answered('preview', await host.preview(binding, { settings, shape }), { shape }),
    resolveBinding: async (binding, { shape, settings } = {}) => host.preview(binding, { settings: settings || {}, shape }),
  });
}

export const Composition = Object.freeze({
  BUILTIN_EDITOR_MANIFESTS,
  BUILTIN_FIELD_KINDS,
  BUILTIN_PORT_MANIFESTS,
  EDITOR_FIELD_WORDS: EDITOR_FIELD_WORDS_LIVE,
  EDITOR_WORDS_OWNER,
  Recipe,
  applyFieldValue,
  editorFieldMessages: runtimeFieldMessages,
  loadEditorWords,
  parseFieldSubmission,
  renderFieldFallback,
  resolveFieldKind,
  validateFieldKinds,
  validateFieldValue,
  VALUE_TYPES,
  checkPortValue,
  checkFragmentDescriptor,
  FRAGMENT_DESCRIPTOR_SCHEMA,
  publishEffects,
  createPortRegistry,
  defineCompositionScope,
  startInlineEdit,
  normalizeInline,
  inlineText,
  BUILTIN_TYPE_MANIFESTS,
  createRegistry,
  extendRegistry,
  compositionTypeFromSmartManifest,
  describeRegions,
  normalize,
  hooksFromHandoff,
  projectDocumentEditorFields,
  projectEditorFields,
  render,
  resolveRecipe,
  parseRecipeJson,
  stableStringify,
  validate,
  validateEditorManifest,
  // One block editor (2026-11-03): catalogue, layout utilities, own
  // modifiers, site blocks, named places and data.
  BINDING_STATES,
  BUILTIN_CATALOGUE,
  BUILTIN_CATALOGUE_ALSO_IN,
  BUILTIN_CATALOGUE_ICONS,
  BUILTIN_CATALOGUE_KEYWORDS,
  CATALOGUE_GROUPS,
  CATALOGUE_GROUP_ALIASES,
  CATALOGUE_GROUP_TABLE,
  CATALOGUE_TABS,
  DATA_SHAPES,
  SOURCE_PORT,
  UTILITY_BREAKPOINTS,
  bindingSettings,
  catalogue,
  catalogueEntry,
  entryGroups,
  checkModifiers,
  checkSourceAnswer,
  composedEditorFields,
  composedInstance,
  composedPart,
  composedTextPaths,
  createShapeRegistry,
  createSourcePort,
  defineComposedType,
  demoData,
  PARAMETER_SETS,
  PRINTED_ELEMENTS,
  checkPrintedElements,
  elementInputs,
  effectiveProps,
  expandParameterSets,
  parameterSetFields,
  printElement,
  withParameterSetFields,
  expandComposed,
  instantiateVariant,
  ownModifiers,
  slotAccepts,
  slotPlaces,
  upgradeComposed,
  utilityClasses,
  utilityClassSpace,
  utilityPartClasses,
  validateTypeManifest,
  valuesByBreakpoint,
  // Block standard F5 (core.runtime 1.81.0): the helpers sf-editor bundled
  // from these modules, so it takes them from the runtime instead.
  isComposed,
  textFields,
  isBreakpointValue,
  isResponsive,
  inlineLength,
  sliceInline,
  readInlineDom,
  renderInlineDom,
  textOffset,
  // Block standard F1-F4 (core.runtime 1.81.0): fields edited in place,
  // places, marks and their check.
  IN_PLACE_FIELD_KINDS,
  MARK_ATTRIBUTES,
  checkFieldValue,
  checkMarks,
  emptyFieldValue,
  emptyItem,
  inPlaceKind,
  validatePlaces,
  // Block standard F5 (core.runtime 1.84.0): the gear's quick fields and the
  // conversions between blocks; validateEditorManifest checks both, the
  // conversions' targets against options.types.
  CONVERSION_LOSSES,
  QUICK_MAX,
  QUICK_MIN,
  // In-place actions (core.runtime 1.98.0, type manifest schema 1.8.0): a
  // place's repeated parts and a block's run, what an editor offers on one
  // part; validateTypeManifest checks both.
  ITEM_ACTIONS,
  ITEM_AXES,
  slotItems,
  typeRun,
});

if (typeof globalThis !== 'undefined') {
  globalThis.SF = globalThis.SF || {};
  globalThis.SF.Composition = Composition;
  defineCompositionScope();
  definePageHost();
  defineFragmentBoundary();
}

export default Composition;

export { Recipe, parseRecipeJson, recipeDigest, recipeNodeId, resolveRecipe };
export { BUILTIN_EDITOR_MANIFESTS, EDITOR_WORDS_OWNER, loadEditorWords, projectDocumentEditorFields, projectEditorFields, validateEditorManifest };
export { EDITOR_FIELD_WORDS_LIVE as EDITOR_FIELD_WORDS, runtimeFieldMessages as editorFieldMessages };
export { BUILTIN_TYPE_MANIFESTS };
export { describeRegions, stableStringify };
export { BUILTIN_PORT_MANIFESTS, VALUE_TYPES, checkPortValue, createPortRegistry, defineCompositionScope };
export { FRAGMENT_DESCRIPTOR_SCHEMA, checkFragmentDescriptor, defineFragmentBoundary, definePageHost, publishEffects };
export { INLINE_MARKS, inlineText, marksIn, normalizeInline, replaceRange, setLink, startInlineEdit, toggleMark };
export { BUILTIN_FIELD_KINDS, applyFieldValue, parseFieldSubmission, renderFieldFallback, resolveFieldKind, validateFieldKinds, validateFieldValue };
export { MODIFIERS_EXTENSION, UTILITY_BREAKPOINTS, checkModifiers, ownModifiers, utilityClassSpace, utilityClasses, valuesByBreakpoint };
export { BUILTIN_CATALOGUE, BUILTIN_CATALOGUE_ALSO_IN, BUILTIN_CATALOGUE_ICONS, BUILTIN_CATALOGUE_KEYWORDS, CATALOGUE_GROUPS, CATALOGUE_GROUP_ALIASES, CATALOGUE_GROUP_TABLE, CATALOGUE_TABS, catalogue, catalogueEntry, entryGroups, instantiateVariant, slotAccepts, slotPlaces };
export { COMPOSED_EXTENSION, composedInstance, composedPart, composedTextPaths, expandComposed };
export { BINDING_STATES, DATA_EXTENSION, DATA_SHAPES, RUNTIME_OWNER, SOURCE_PORT, bindingSettings, createShapeRegistry, demoData };
export { PARAMETER_SETS, PARAMETER_SET_NAMES, effectiveProps, expandParameterSets, parameterSetFields, parameterSetParts, utilityPartClasses, validateParameterSets, withParameterSetFields };
export { PRINTED_ELEMENTS, elementInputs };
export { inlineLength, isBreakpointValue, isComposed, isResponsive, readInlineDom, renderInlineDom, sliceInline, textFields, textOffset };
export { CONVERSION_LOSSES, IN_PLACE_FIELD_KINDS, MARK_ATTRIBUTES, QUICK_MAX, QUICK_MIN, checkFieldValue, emptyFieldValue, emptyItem, inPlaceKind, validatePlaces };
