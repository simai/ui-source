#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_EDITOR_MANIFESTS, BUILTIN_PORT_MANIFESTS, BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { PORT_ELEMENT_ALIASES, VALUE_TYPES, valueTypeName } from '../src/core/js/composition/routing.mjs';
import { fieldKindRegistry } from '../src/core/js/composition/fields.mjs';
import { EDITOR_FIELD_WORDS, EDITOR_WORDS_OWNER, fieldWords } from '../src/core/js/composition/editor-words.mjs';
import { stableStringify } from '../src/core/js/composition/index.mjs';
import { schemaFields } from '../src/core/js/composition/schema-name.mjs';
import { BUILTIN_CATALOGUE, BUILTIN_CATALOGUE_ALSO_IN, BUILTIN_CATALOGUE_ICONS, BUILTIN_CATALOGUE_KEYWORDS, CATALOGUE_GROUPS, CATALOGUE_GROUP_ALIASES, CATALOGUE_GROUP_TABLE, CATALOGUE_TABS } from '../src/core/js/composition/catalogue.mjs';
import { BINDING_STATES, DATA_SHAPES, SOURCE_PORT } from '../src/core/js/composition/data.mjs';
import { UTILITY_BREAKPOINTS } from '../src/core/js/composition/utilities.mjs';
import { parameterSetTable } from '../src/core/js/composition/parameter-sets.mjs';
import { CONVERSION_KEYS, CONVERSION_LOSSES, CONVERSION_MAX, IN_PLACE_FIELD_KINDS, ITEM_ACTIONS, ITEM_AXES, MARK_ATTRIBUTES, QUICK_MAX, QUICK_MIN, SLOT_ACCEPTS, SLOT_ROLES, TABLE_HEADERS, TEXT_ENTER, TEXT_INLINE, TEXT_VIEW } from '../src/core/js/composition/block-standard.mjs';
import { registerLanguageFile } from './language-file-node.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The built-in types' Russian catalogue keywords are read from the word
// registry (owner decision C282): the ru language file's editor words,
// registered here as a page that includes the file has them, so the types
// contract keeps both languages.
registerLanguageFile('ru', root);
const outputPath = resolve(root, 'src/core/contracts/composition-types.v1.json');
const editorOutputPath = resolve(root, 'src/core/contracts/composition-editor-manifests.v1.json');
const portOutputPath = resolve(root, 'src/core/contracts/composition-ports.v1.json');
const kindOutputPath = resolve(root, 'src/core/contracts/composition-editor-field-kinds.v1.json');
const wordsOutputPath = resolve(root, 'src/core/contracts/composition-editor-words.v1.json');
// The one block editor's tables (2026-11-03), for a host without JavaScript:
// the catalogue groups and where the SIMAI Framework's types stand, the data
// shapes with the states a data block draws and the source port's requests,
// and the breakpoints a layout parameter is held by.
const blocksOutputPath = resolve(root, 'src/core/contracts/composition-blocks.v1.json');
// Smart elements a block's renderer may print (one block editor, 2026-11-03):
// each element's inputs as its smart.manifest.json declares them, without
// what a block must not print -- an inline style, free classes, the template
// switch, runtime state, an object, and the legacy and alias names (the
// manifest says so in the input's description). The table is written as a
// module the runtime imports and into composition-blocks.v1.json.
// Since 2026-11-04 the form fields too (form.input, form.textarea,
// form.checkbox, form.switch, form.select).
const PRINTED = [['sf-button', 'button'], ['sf-button-icon', 'button-icon'], ['sf-badge', 'badge'], ['sf-icon', 'icon'],
  ['sf-input', 'input'], ['sf-input-textarea', 'input-textarea'], ['sf-checkbox', 'checkbox'], ['sf-switch', 'switch'], ['sf-dropdown', 'dropdown']];
// An input whose value is a list in the manifest but which the element also
// reads printed, as JSON text: sf-dropdown's options (its observed attribute).
const PRINTED_AS_TEXT = { 'sf-dropdown': { options: { type: 'string' } } };
const NOT_PRINTED = new Set(['template', 'root-class', 'root-style', 'loaded']);
const ALIAS = /legacy name|compatibility alias|dated alias/iu;
const elementsPath = resolve(root, 'src/core/js/composition/elements.generated.mjs');
const elementTable = Object.fromEntries(PRINTED.map(([element, folder]) => {
  const manifest = JSON.parse(readFileSync(resolve(root, `src/smart/${folder}/smart.manifest.json`), 'utf8'));
  if (manifest.custom_element !== element) throw new Error(`printed_element_mismatch:${element}`);
  const properties = Object.fromEntries(Object.entries(manifest.inputs.properties)
    .filter(([key, schema]) => !NOT_PRINTED.has(key) && !ALIAS.test(schema.description || '') && ['string', 'boolean', 'integer', 'number'].includes(schema.type))
    .map(([key, schema]) => [key, Object.fromEntries(Object.entries(schema).filter(([name]) => ['type', 'enum', 'default', 'minimum', 'maximum'].includes(name)))]));
  return [element, { kind: 'custom-element', manifest: manifest.id, version: manifest.version, inputs: { type: 'object', additionalProperties: false, properties: { ...properties, ...(PRINTED_AS_TEXT[element] ?? {}) } } }];
}));
// sf-divider is a class component (component.content-divider): no element,
// an <hr> with its classes.
elementTable['sf-divider'] = {
  kind: 'class',
  component: 'component.content-divider',
  inputs: { type: 'object', additionalProperties: false, properties: { orientation: { type: 'string', enum: ['horizontal', 'vertical'], default: 'horizontal' } } },
};
const elementsOutput = `// Generated by scripts/generate-composition-contracts.mjs from src/smart/*/smart.manifest.json; do not edit.
// The smart elements a block's renderer may print, with the inputs it may set (elements.mjs).
export const PRINTED_ELEMENT_TABLE = Object.freeze(${JSON.stringify(JSON.parse(stableStringify(elementTable)), null, 2)});
`;

const output = `${JSON.stringify(JSON.parse(stableStringify({
  ...schemaFields('simai.composition.type-registry', 1),
  entries: BUILTIN_TYPE_MANIFESTS,
})), null, 2)}\n`;
const editorOutput = `${JSON.stringify(JSON.parse(stableStringify({
  ...schemaFields('simai.composition.editor-manifest-registry', 1),
  entries: BUILTIN_EDITOR_MANIFESTS,
})), null, 2)}\n`;

const portOutput = `${JSON.stringify(JSON.parse(stableStringify({
  ...schemaFields('simai.composition.port-registry', 1),
  value_types: Object.fromEntries(Object.entries(VALUE_TYPES).map(([name, type]) => [name, { summary: type.summary, schema: type.schema }])),
  // The bare name each type is read by (value-types-without-version): the
  // keys above keep the older labels so a reader keyed by them still finds them.
  value_type_names: Object.fromEntries(Object.keys(VALUE_TYPES).map((label) => [valueTypeName(label), label])),
  entries: BUILTIN_PORT_MANIFESTS,
  // Former element names read as their new ones until remove_after, for a
  // reader without JavaScript (routing.mjs PORT_ELEMENT_ALIASES).
  element_aliases: PORT_ELEMENT_ALIASES,
})), null, 2)}\n`;
const kindOutput = `${JSON.stringify(fieldKindRegistry(), null, 2)}\n`;
// The words of the built-in editor manifests, for a host without JavaScript:
// the same keys renderFieldFallback reads from messages.
// English is built into the module, Russian is a language file (owner
// decision C282): the contract still gives both, read from the language
// folder, so a host without JavaScript is unchanged.
const editorLanguage = (code) => JSON.parse(readFileSync(resolve(root, `src/core/js/lang/editor/${code}.json`), 'utf8')).runtime;
const wordsOutput = `${JSON.stringify(JSON.parse(stableStringify({
  ...schemaFields('simai.composition.editor-words', 1),
  owner: EDITOR_WORDS_OWNER,
  words: { ...EDITOR_FIELD_WORDS, ru: fieldWords(editorLanguage('ru')) },
})), null, 2)}\n`;
const blocksOutput = `${JSON.stringify(JSON.parse(stableStringify({
  ...schemaFields('simai.composition.blocks', 1),
  // Since 2026-11-04: each group's icon and word, the groups' dated aliases,
  // and each offered built-in type's icon (a type's own catalogue.icon wins).
  // Since type manifest 1.6.0 the further groups a built-in type stands in
  // (also_in; a type's own catalogue.also_in wins). Since core.runtime
  // 1.98.0 the search words of the built-in types that carry none in their
  // manifest (keywords: en and ru; a type's own catalogue.keywords wins).
  catalogue: { groups: CATALOGUE_GROUPS, group_table: CATALOGUE_GROUP_TABLE, group_aliases: CATALOGUE_GROUP_ALIASES, tabs: CATALOGUE_TABS, builtin: BUILTIN_CATALOGUE, icons: BUILTIN_CATALOGUE_ICONS, also_in: BUILTIN_CATALOGUE_ALSO_IN, keywords: BUILTIN_CATALOGUE_KEYWORDS, variant_extension: 'simai.composition:variant' },
  utilities: { keyword: 'x-simai-utility', breakpoints: UTILITY_BREAKPOINTS, modifiers_extension: 'simai.composition:modifiers' },
  data: { shapes: DATA_SHAPES, states: BINDING_STATES, extension: 'simai.composition:data', runtime_owner: 'section', source_port: SOURCE_PORT },
  composed: { extension: 'simai.composition:composed', renderer: 'composed', text_path: '<node id>/<field>' },
  parameter_sets: { field: 'parameter_sets', defaults_field: 'parameter_defaults', part_attribute: 'data-sf-composition-part', sets: parameterSetTable() },
  elements: elementTable,
  // Since core.runtime 1.81.0 (the block standard, type manifest 1.7.0): the
  // field kinds edited in place, the marks a renderer writes for an editor
  // (render option editing) and the words of a place.
  block_standard: {
    field_kinds: IN_PLACE_FIELD_KINDS,
    text: { inline: TEXT_INLINE, enter: TEXT_ENTER, view: TEXT_VIEW },
    table: { header: TABLE_HEADERS },
    marks: MARK_ATTRIBUTES,
    render_option: 'editing',
    places: { role: SLOT_ROLES, accepts: SLOT_ACCEPTS, exclude: 'type names', depth: '1..16, levels of the block\'s own type inside each other' },
    // Since core.runtime 1.84.0 (F5): the gear's quick fields and the
    // conversions between blocks (editor manifest converts_to).
    quick: { field: 'quick', max: QUICK_MAX, min: QUICK_MIN },
    conversions: { field: 'converts_to', keys: CONVERSION_KEYS, losses: CONVERSION_LOSSES, place_address: 'slot:<name>', max: CONVERSION_MAX },
    // Since core.runtime 1.98.0 (in-place actions, type manifest 1.8.0): a
    // place's repeated parts (items) and a block's run, what an editor offers
    // on one part; the limits are the place's min and max.
    items: { slot_field: 'items', type_field: 'run', axes: ITEM_AXES, actions: ITEM_ACTIONS, name_field: 'title_field', kind_field: 'kind_field', handle_mark: MARK_ATTRIBUTES.handle },
  },
})), null, 2)}\n`;
const current = (path) => { try { return readFileSync(path, 'utf8'); } catch { return null; } };

if (process.argv.includes('--check')) {
  if (current(outputPath) !== output || current(editorOutputPath) !== editorOutput || current(portOutputPath) !== portOutput || current(kindOutputPath) !== kindOutput || current(wordsOutputPath) !== wordsOutput || current(blocksOutputPath) !== blocksOutput || current(elementsPath) !== elementsOutput) {
    process.stderr.write('composition_contract_registry_drift\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('composition contracts are current\n');
  }
} else {
  writeFileSync(outputPath, output);
  writeFileSync(editorOutputPath, editorOutput);
  writeFileSync(portOutputPath, portOutput);
  writeFileSync(kindOutputPath, kindOutput);
  writeFileSync(wordsOutputPath, wordsOutput);
  writeFileSync(blocksOutputPath, blocksOutput);
  writeFileSync(elementsPath, elementsOutput);
  process.stdout.write(`${outputPath}\n${editorOutputPath}\n${portOutputPath}\n${kindOutputPath}\n${wordsOutputPath}\n${blocksOutputPath}\n${elementsPath}\n`);
}
