import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {SAFE_HREF, findRegion, loadCases, runKit} from '../src/core/contracts/ports/simai.document-port/1.1.0/kit/run.mjs';

// simai.document-port 1.1.0 (origin levels, owner yes 2026-12-16 q-39185304b9; 1.0.3 with valid Composition case documents,
// 1.0.2, 1.0.1 and 1.0.0 as released, never changed): the host storage seam of a composition
// document. One storage element per site, section or page level, a value per
// language, one revision for every language (owner decision 2026-11-10, item 7),
// no record lock (item 4), areas inherited by the Recipe rule. The port is
// modelled on simai.mail-port (ui-mail) and the Framework's chat port; seven of
// its intents are bx-simai.layout's seven document actions, and 1.1.0 adds
// document.open-level: a part of the page is edited at the level it comes from.
const root = resolve(import.meta.dirname, '..');
const at = join(root, 'src/core/contracts/ports/simai.document-port/1.1.0');
const released = join(root, 'src/core/contracts/ports/simai.document-port/1.0.3');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const port = read(join(at, 'port.json'));
const schema = read(join(at, 'document-port.schema.json'));
const manifest = read(join(at, 'kit/manifest.json'));
const cases = loadCases(join(at, 'kit'));
const ANSWERS = ['applied', 'conflict', 'refused', 'unavailable'];
const BASE = 'https://simai.io/contracts/ports/simai.document-port/1.1.0/';

// ui-source has no dependencies: a strict validator of the keywords these
// schemas use, refusing any other (as scripts/manifest-schema.mjs does).
const SCHEMAS = new Map();
const KEYWORDS = new Set(['type', 'properties', 'required', 'additionalProperties', 'propertyNames', 'items', 'minItems', 'maxItems', 'uniqueItems',
  'enum', 'const', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'minProperties', 'maxProperties', '$ref', 'oneOf', 'anyOf', 'allOf', 'format',
  '$schema', '$id', 'title', 'description', '$defs', 'x-simai-version', 'if', 'then', 'else', 'not']);
const kindOf = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value);
function validator(schema, base) {
  const errors = [];
  const resolveRef = (ref, from) => {
    const [file, fragment = ''] = ref.split('#');
    const url = file ? new URL(file, from).href : from;
    const document = SCHEMAS.get(url);
    if (!document) throw new Error(`schema ${url} is not known`);
    const target = fragment ? fragment.split('/').slice(1).reduce((node, key) => node?.[key], document) : document;
    if (!target) throw new Error(`no ${ref} from ${from}`);
    return [target, url];
  };
  const check = (node, data, path, from) => {
    for (const keyword of Object.keys(node)) if (!KEYWORDS.has(keyword)) throw new Error(`keyword ${keyword} is not supported`);
    const before = errors.length;
    if (node.$ref) { const [target, url] = resolveRef(node.$ref, from); check(target, data, path, url); }
    if (node.type !== undefined) {
      const types = [].concat(node.type);
      if (!types.some((type) => type === kindOf(data) || (type === 'number' && kindOf(data) === 'integer'))) { errors.push(`${path} must be ${types.join('|')}`); return; }
    }
    if (node.const !== undefined && JSON.stringify(node.const) !== JSON.stringify(data)) errors.push(`${path} must be ${JSON.stringify(node.const)}`);
    if (node.enum && !node.enum.some((one) => JSON.stringify(one) === JSON.stringify(data))) errors.push(`${path} must be one of ${node.enum.join(', ')}`);
    if (typeof data === 'number') {
      if (node.minimum !== undefined && data < node.minimum) errors.push(`${path} below ${node.minimum}`);
      if (node.maximum !== undefined && data > node.maximum) errors.push(`${path} above ${node.maximum}`);
    }
    if (typeof data === 'string') {
      if (node.minLength !== undefined && [...data].length < node.minLength) errors.push(`${path} too short`);
      if (node.maxLength !== undefined && [...data].length > node.maxLength) errors.push(`${path} too long`);
      if (node.pattern && !new RegExp(node.pattern, 'u').test(data)) errors.push(`${path} must match ${node.pattern}`);
    }
    if (Array.isArray(data)) {
      if (node.minItems !== undefined && data.length < node.minItems) errors.push(`${path} needs ${node.minItems} items`);
      if (node.maxItems !== undefined && data.length > node.maxItems) errors.push(`${path} has over ${node.maxItems} items`);
      if (node.uniqueItems && new Set(data.map((one) => JSON.stringify(one))).size !== data.length) errors.push(`${path} repeats an item`);
      if (node.items) data.forEach((one, index) => check(node.items, one, `${path}/${index}`, from));
    }
    if (kindOf(data) === 'object') {
      const keys = Object.keys(data);
      if (node.minProperties !== undefined && keys.length < node.minProperties) errors.push(`${path} needs ${node.minProperties} keys`);
      if (node.maxProperties !== undefined && keys.length > node.maxProperties) errors.push(`${path} has over ${node.maxProperties} keys`);
      for (const name of node.required ?? []) if (!Object.hasOwn(data, name)) errors.push(`${path} must have ${name}`);
      for (const [name, value] of Object.entries(data)) {
        if (node.propertyNames) check(node.propertyNames, name, `${path}/${name}`, from);
        if (node.properties && Object.hasOwn(node.properties, name)) check(node.properties[name], value, `${path}/${name}`, from);
        else if (node.additionalProperties === false) errors.push(`${path}/${name} is not declared`);
        else if (node.additionalProperties && node.additionalProperties !== true) check(node.additionalProperties, value, `${path}/${name}`, from);
      }
    }
    for (const part of node.allOf ?? []) check(part, data, path, from);
    const passes = (part) => { const mark = errors.length; check(part, data, path, from); const ok = errors.length === mark; errors.length = mark; return ok; };
    if (node.if) { if (passes(node.if)) { if (node.then) check(node.then, data, path, from); } else if (node.else) check(node.else, data, path, from); }
    if (node.not && passes(node.not)) errors.push(`${path} must not match not`);
    if (node.oneOf && node.oneOf.filter(passes).length !== 1) errors.push(`${path} must match exactly one of oneOf`);
    if (node.anyOf && !node.anyOf.some(passes)) errors.push(`${path} must match one of anyOf`);
    return errors.length === before;
  };
  const validate = (data) => { errors.length = 0; check(schema, data, '', base); validate.errors = [...errors]; return errors.length === 0; };
  return validate;
}
const register = (document) => SCHEMAS.set(document.$id, document);
register(read(join(root, 'src/core/contracts/composition-document.v1.schema.json')));
register(schema);
const compile = (fragment, name) => validator(fragment, `${BASE}${name}`);
const ajv = {compile: (document) => { register(document); return validator(document, document.$id); }, getSchema: (id) => validator(SCHEMAS.get(id), id)};

test('the port is a composite host port of sf-editor, 1.1.0 with no previous major', () => {
  const validate = ajv.compile(read(join(root, 'src/core/contracts/composite-host-port.v1.schema.json')));
  assert.ok(validate(port), JSON.stringify(validate.errors));
  assert.equal(port.port, 'simai.document-port');
  assert.equal(port.version, '1.1.0');
  assert.equal(port.component, 'smart.editor');
  assert.equal(port.element, 'sf-editor');
  assert.equal(port.compatibility.previous_major, null);
  assert.deepEqual(port.answer.schema.properties.answer.enum, ANSWERS);
  assert.doesNotMatch(JSON.stringify(port) + JSON.stringify(schema), /sf5/u);
});

test('eight intents, the seven document actions and open-level; writes carry their revision or client_key', () => {
  assert.deepEqual(Object.keys(port.intents), ['document.load', 'document.resolve', 'document.open-level', 'document.save', 'history.list', 'document.restore', 'document.publish', 'document.rollback']);
  for (const [name, intent] of Object.entries(port.intents)) {
    assert.match(intent.event, /^document-port:[a-z-]+$/u, name);
    assert.equal(intent.payload.additionalProperties, false, `${name}: a closed payload`);
    assert.ok(intent.capability === null || intent.capability in port.capabilities, `${name}: ${intent.capability}`);
    compile(intent.payload, `payload-${name}`);
    compile(intent.answer_data, `answer-${name}`);
  }
  for (const [name, capability] of Object.entries(port.capabilities)) {
    for (const intent of capability.intents ?? []) assert.equal(port.intents[intent].capability, name, `${name} names ${intent}`);
    for (const key of capability.data ?? []) assert.ok(key in port.data, `${name}: data ${key}`);
  }
  for (const name of ['document.save', 'document.restore', 'document.publish', 'document.rollback']) {
    assert.equal(port.intents[name].carries_revision, true, name);
    assert.ok(port.intents[name].answers.includes('conflict'), `${name}: conflict`);
  }
  assert.ok(port.intents['document.save'].payload.required.includes('expected_revision'));
  for (const name of ['document.restore', 'document.publish', 'document.rollback']) assert.ok(port.intents[name].payload.required.includes('client_key'), name);
  assert.equal(Object.keys(port.intents).some((name) => /lock/u.test(name)), false, 'no record lock (owner 2026-11-10, item 4)');
  assert.equal(schema.$defs.limits.properties.max_nodes.maximum, 200);
  assert.equal(schema.$defs.limits.properties.max_bytes.maximum, 262144);
  assert.deepEqual(schema.$defs.area_state.enum, ['inherited', 'replaced', 'cleared']);
});

test('the kit: every case a file, payloads valid, all four answers exercised, the digest pinned', () => {
  assert.equal(manifest.schema, 'simai.composite.host-port.conformance.v1');
  assert.equal(manifest.port, port.port);
  assert.equal(manifest.version, port.version);
  assert.deepEqual(manifest.answers, ANSWERS);
  assert.equal(port.conformance.cases, manifest.cases.length);
  assert.deepEqual(readdirSync(join(at, 'kit/cases')).sort(), manifest.cases.map((id) => `${id}.json`).sort());
  assert.ok(existsSync(join(at, 'kit/README.md')));
  const seen = new Set();
  const covered = new Set();
  for (const kase of cases) {
    assert.equal(kase.when.intent, kase.intent, kase.id);
    assert.ok(/[.]$/u.test(kase.summary) && kase.summary.length > 20, `${kase.id}: a summary in words`);
    seen.add(kase.then.answer);
    const intent = port.intents[kase.intent];
    if (!intent) { assert.equal(kase.then.answer, 'refused', `${kase.id}: an undeclared intent is refused`); continue; }
    covered.add(kase.intent);
    // A case carries its intent's capability, or (for an intent every host has)
    // the capability whose behaviour it checks; it applies to the hosts that announce it.
    if (intent.capability) assert.equal(kase.capability, intent.capability, `${kase.id}: the intent's capability`);
    else assert.ok(kase.capability === null || (kase.capability in port.capabilities && kase.given.capabilities.includes(kase.capability)), `${kase.id}: ${kase.capability}`);
    assert.ok(intent.answers.includes(kase.then.answer), `${kase.id}: ${kase.then.answer}`);
    const validate = compile(intent.payload, `case-${kase.id}`);
    // A case that tests the host's own validation sends what the host must refuse.
    if (!['save-refused-as-invalid-changes-nothing', 'open-level-payload-with-a-ref-is-refused-invalid'].includes(kase.id)) assert.ok(validate(kase.when.payload), `${kase.id}: ${JSON.stringify(validate.errors)}`);
    for (const key of kase.then.data_must_include ?? []) assert.ok(key in port.data, `${kase.id}: data ${key}`);
    for (const key of kase.then.answer_must_include ?? []) assert.ok(key in port.answer.schema.properties, `${kase.id}: answer ${key}`);
    if (intent.capability && kase.then.answer !== 'refused') assert.ok(kase.given.capabilities.includes(intent.capability), `${kase.id}: the host announces ${intent.capability}`);
  }
  assert.deepEqual([...seen].sort(), ANSWERS);
  assert.deepEqual([...covered].sort(), Object.keys(port.intents).sort(), 'every intent has a case');
});

// ---------------------------------------------------------------------------
// A reference host in memory: the kit is answerable, and the runner reads it.

const bytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');
const countNodes = (node) => (node && typeof node === 'object' ? 1 + Object.values(node.slots ?? {}).flat().reduce((sum, child) => sum + countNodes(child), 0) : 0);
// The regions shell: since 1.0.3 the kit's documents have layout.regions as their root (a main, banner or
// contentinfo region is refused inside layout.page); a stored value of 1.0.0-1.0.2 kept it under a layout.page.
const shellPathOf = (document) => {
  if (document?.root?.type === 'layout.regions') return {shell: document.root, path: '/root'};
  const index = (document?.root?.slots?.default ?? []).findIndex((node) => node.type === 'layout.regions');
  return index < 0 ? {shell: null, path: null} : {shell: document.root.slots.default[index], path: `/root/slots/default/${index}`};
};
const regionsOf = (document) => shellPathOf(document).shell?.slots?.regions ?? [];
const stateOf = (region) => (region ? (region.slots?.default?.length ? 'replaced' : 'cleared') : 'inherited');
const validDocument = ajv.getSchema('https://simai.io/contracts/composition-document.v1.schema.json');
// Equal, key order aside (the round-trip rule).
const canonical = (value) => (Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value);
const same = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
const unmarked = (region) => {
  const copy = structuredClone(region);
  if (copy.extensions) { delete copy.extensions['simai:area']; if (!Object.keys(copy.extensions).length) delete copy.extensions; }
  return copy;
};
const stripMarks = (document) => {
  const copy = structuredClone(document);
  for (const region of regionsOf(copy)) if (region.extensions) { delete region.extensions['simai:area']; if (!Object.keys(region.extensions).length) delete region.extensions; }
  return copy;
};

function memoryHost() {
  let state;
  let counter;
  const ok = (data) => ({answer: 'applied', data});
  const refused = (reason, data) => ({answer: 'refused', reason, message: `refused: ${reason}`, ...(data ? {data} : {})});
  const has = (capability) => state.capabilities.includes(capability);
  // Draft 3: a publication made outside the port is the fixture's object {id: null, ...}.
  const published = () => (state.published && typeof state.published === 'object' ? structuredClone(state.published) : state.publications.find((one) => one.id === state.published) ?? null);
  const current = () => ({revision: state.revision, values: structuredClone(state.values), published: published(), ...(has('levels') ? resolveAll(state.values) : {})});
  const rights = () => state.rights ?? {save: true, publish: has('publish')};
  const mayWrite = (language) => rights().save && (!rights().languages || rights().languages.includes(language));
  const conflict = (reason) => ({answer: 'conflict', reason, message: reason, current_revision: state.revision, current: current()});
  const chain = () => [state.target, ...(state.target.parents ?? [])];
  const valuesOf = (level, values) => (level.ref === state.target.ref ? values : state.parents?.[level.ref]?.values ?? {});
  const lockedAbove = (name) => (state.target.parents ?? []).find((level) => state.parents?.[level.ref]?.locked?.includes(name));
  function resolveAll(values) {
    const resolved = {};
    const areas = {};
    const names = [...new Set(chain().slice().reverse().flatMap((level) => Object.values(valuesOf(level, values)).flatMap((document) => regionsOf(document).map((region) => region.props.name))))];
    for (const [language, own] of Object.entries(values)) {
      const document = structuredClone(chain().at(-1).ref === state.target.ref ? own : state.parents[chain().at(-1).ref].values[language] ?? own);
      document.id = own.id;
      const shell = regionsOf(document);
      for (const name of names) {
        const origin = chain().find((level) => regionsOf(valuesOf(level, values)[language]).some((region) => region.props.name === name));
        const source = regionsOf(valuesOf(origin, values)[language]).find((region) => region.props.name === name);
        const locked = Boolean(lockedAbove(name));
        const mark = {origin: origin.level, origin_ref: origin.ref, state: origin.ref === state.target.ref ? stateOf(source) : 'inherited', locked};
        const region = structuredClone(source);
        region.extensions = {...(region.extensions ?? {}), 'simai:area': mark};
        const index = shell.findIndex((one) => one.props.name === name);
        if (index >= 0) shell[index] = region; else shell.push(region);
        areas[name] = mark;
      }
      resolved[language] = document;
    }
    return {resolved, areas};
  }
  // The parent's area a region marked inherited stands for, in one language.
  // 1.1.0 origin-levels: the level an area comes from is opened with its own port (one per call).
  const parentEntry = (ref) => (state.target.parents ?? []).find((level) => level.ref === ref);
  const levelPort = (ref, target, levelRights) => ({
    id: 'simai.document-port',
    capabilities: [],
    async send(intent, payload = {}) {
      const level = state.parents[ref];
      level.revision ??= '1';
      if (intent === 'document.load') return ok({target, revision: level.revision, languages: state.languages, values: structuredClone(level.values), rights: levelRights, limits: state.limits});
      if (intent === 'document.save') {
        if (!levelRights.save) return refused('access-denied');
        if (payload.expected_revision !== level.revision) return {answer: 'conflict', reason: 'stale-revision', message: 'stale-revision', current_revision: level.revision, current: {revision: level.revision, values: structuredClone(level.values)}};
        const refusal = checkValues(payload.values);
        if (refusal) return refusal;
        for (const [language, document] of Object.entries(payload.values)) {
          if (document === null) delete level.values[language];
          else level.values[language] = stripMarks(document);
        }
        level.revision = String(Number(level.revision) + 1);
        return ok({revision: level.revision, values: structuredClone(level.values)});
      }
      return refused(intent in port.intents ? 'capability-not-provided' : 'unknown-intent');
    },
  });
  function openLevel(payload) {
    if (!payload || Object.keys(payload).some((key) => key !== 'area') || !/^[a-z][a-z0-9-]{0,31}$/u.test(payload.area ?? '')) return refused('invalid');
    const mark = resolveAll(state.values).areas[payload.area];
    if (!mark) return refused('not-found');
    if (mark.origin_ref === state.target.ref) return ok({target: structuredClone(state.target), rights: rights(), same: true});
    const level = parentEntry(mark.origin_ref);
    const stored = state.parents[mark.origin_ref];
    if (stored.readable === false) return refused('access-denied');
    if (stored.kind === 'preset') return refused('level-not-editable');
    const parents = state.target.parents.slice(state.target.parents.indexOf(level) + 1);
    const target = {level: level.level, ref: level.ref, ...(level.title ? {title: level.title} : {}), parents: structuredClone(parents)};
    const levelRights = structuredClone(level.rights ?? {save: false, publish: false});
    return ok({target, rights: levelRights, port: levelPort(mark.origin_ref, target, levelRights), ...(stored.reach === undefined ? {} : {reach: {pages: stored.reach}})});
  }
  // 1.1.0: with replace, a region the stored value inherits from a parent and the save carries must be named.
  function implicitReplacements(next, replace) {
    const named = new Set(replace);
    const stored = new Set(Object.values(state.values).flatMap((document) => regionsOf(document).map((region) => region.props.name)));
    const diagnostics = [];
    for (const [language, document] of Object.entries(next)) {
      const {path} = shellPathOf(document);
      regionsOf(document).forEach((region, index) => {
        const name = region.props.name;
        if (!stored.has(name) && parentArea(language, name) && !named.has(name)) diagnostics.push({code: 'inherited-area-replaced-implicitly', severity: 'error', path: `${path}/slots/regions/${index}`, language});
      });
    }
    return diagnostics;
  }
  const parentArea = (language, name) => {
    for (const level of state.target.parents ?? []) {
      const region = regionsOf(state.parents?.[level.ref]?.values?.[language]).find((one) => one.props.name === name);
      if (region) return region;
    }
    return null;
  };
  // A save of a resolved document: inherited regions are not stored (refused would-lose when edited); the
  // simai:area key goes, every other extensions key stays.
  function levelValue(language, document) {
    const copy = structuredClone(document);
    const {shell, path} = shellPathOf(copy);
    const diagnostics = [];
    if (shell?.slots?.regions) {
      shell.slots.regions = shell.slots.regions.filter((region, index) => {
        if (region.extensions?.['simai:area']?.state !== 'inherited') return true;
        const bare = unmarked(region);
        if (!same(bare, parentArea(language, region.props?.name))) diagnostics.push({code: 'inherited-area-changed', severity: 'error', path: `${path}/slots/regions/${index}`, language});
        return false;
      });
    }
    return diagnostics.length ? {diagnostics} : {value: stripMarks(copy)};
  }
  function checkValues(values, writing = false) {
    for (const [language, document] of Object.entries(values)) {
      if (!state.languages.includes(language)) return refused('unknown-language');
      if (writing && !mayWrite(language)) return refused('access-denied');
      if (document === null) { if (writing && language === state.languages[0]) return refused('invalid', {diagnostics: [{code: 'main-language-removed', severity: 'error', path: `/values/${language}`, language}]}); continue; }
      if (document.locale !== undefined && document.locale !== language) return refused('structure-mismatch');
      if (!validDocument(document)) return refused('invalid', {diagnostics: [{code: 'schema', severity: 'error', path: validDocument.errors?.[0]?.instancePath ?? '', language}]});
      if (countNodes(document.root) > state.limits.max_nodes || bytes(stripMarks(document)) > state.limits.max_bytes) return refused('too-large');
    }
    return null;
  }
  const load = () => ok({target: state.target, revision: state.revision, languages: state.languages, values: structuredClone(state.values),
    rights: rights(), limits: state.limits,
    ...(has('levels') ? resolveAll(state.values) : {}), ...(has('publish') ? {published: published()} : {})});
  const remembered = (key, params) => {
    const seen = state.keys.get(key);
    if (!seen) return null;
    return JSON.stringify(seen.params) === JSON.stringify(params) ? structuredClone(seen.answer) : conflict('idempotency-conflict');
  };
  const remember = (key, params, answer) => { state.keys.set(key, {params, answer: structuredClone(answer)}); return answer; };
  const draft = (values, extra = {}) => {
    // Draft 3: versions with equal values are one draft, named by the newest revision.
    const unchanged = !Object.keys(extra).length && same(values, state.values);
    if (!unchanged) state.drafts.unshift({revision: state.revision, at: state.at, languages: Object.keys(state.values), values: state.values});
    counter += 1;
    state.revision = String(counter);
    state.at = new Date(Date.UTC(2026, 10, 11, 10, counter)).toISOString();
    state.values = values;
    state.drafts.unshift({revision: state.revision, at: state.at, languages: Object.keys(values), values, ...extra});
    state.drafts.shift();
    state.current = extra;
    return ok({revision: state.revision, values: structuredClone(values), ...(has('levels') ? resolveAll(values) : {})});
  };
  const publish = (revision, languages, from) => {
    for (const one of state.publications) if (one.state === 'published') one.state = 'superseded';
    const publication = {id: `p${state.publications.length + 1}`, revision, state: 'published', at: new Date(Date.UTC(2026, 10, 11, 12, state.publications.length)).toISOString(), languages, ...(from ? {from} : {})};
    state.publications.unshift(publication);
    state.published = publication.id;
    return publication;
  };
  const valuesAt = (revision) => (revision === state.revision ? state.values : state.drafts.find((one) => one.revision === revision)?.values);
  const handlers = {
    'document.load': load,
    'document.resolve': ({values}) => checkValues(values) ?? ok(resolveAll(Object.fromEntries(Object.entries(values).map(([language, document]) => [language, stripMarks(document)])))),
    'document.open-level': openLevel,
    'document.save': (payload) => {
      const {values, expected_revision: expected, client_key: key} = payload;
      if (key) { const again = remembered(key, payload); if (again) return again; }
      if (payload.replace !== undefined && !has('origin-levels')) return refused('capability-not-provided');
      if (!rights().save) return refused('access-denied');
      if (expected !== state.revision) return conflict('stale-revision');
      const refusal = checkValues(values, true);
      if (refusal) return refusal;
      const next = structuredClone(state.values);
      for (const [language, document] of Object.entries(values)) {
        if (document === null) { delete next[language]; continue; }
        const level = levelValue(language, document);
        if (level.diagnostics) return refused('would-lose', {diagnostics: level.diagnostics});
        next[language] = level.value;
      }
      // Draft 3: the whole element's size, when the host announces it.
      if (state.limits.max_total_bytes) {
        const total = Object.values(next).reduce((sum, document) => sum + bytes(stripMarks(document)), 0);
        if (total > state.limits.max_total_bytes) return refused('too-large', {diagnostics: [{code: 'max-total-bytes', severity: 'error', path: '/values', limit: state.limits.max_total_bytes, total}]});
      }
      if (has('levels') || state.parents) {
        const shapes = Object.values(next).map((document) => JSON.stringify(regionsOf(document).map((region) => [region.props.name, stateOf(region)]).sort()));
        if (new Set(shapes).size > 1) return refused('structure-mismatch');
        for (const region of regionsOf(Object.values(next)[0] ?? {})) if (lockedAbove(region.props.name)) return refused('area-locked');
      }
      if (payload.replace !== undefined) {
        const diagnostics = implicitReplacements(next, payload.replace);
        if (diagnostics.length) return refused('would-lose', {diagnostics});
      }
      const answer = draft(next);
      return key ? remember(key, payload, answer) : answer;
    },
    'history.list': ({limit = 20, before, before_publication: beforePublication} = {}) => {
      const drafts = [{revision: state.revision, at: state.at, languages: Object.keys(state.values), ...(state.current ?? {})}, ...state.drafts.map(({values, ...entry}) => entry)];
      const publications = state.publications.map((one) => ({...one}));
      const from = (list, at, key) => {
        if (at === undefined) return 0;
        const index = list.findIndex((one) => one[key] === at);
        return index < 0 ? -1 : index + 1;
      };
      const d = from(drafts, before, 'revision');
      const p = from(publications, beforePublication, 'id');
      if (d < 0 || p < 0) return refused('not-found');
      return ok({drafts: drafts.slice(d, d + limit), publications: publications.slice(p, p + limit),
        more: {drafts: drafts.length > d + limit, publications: publications.length > p + limit}});
    },
    'document.restore': (payload) => {
      const again = remembered(payload.client_key, payload);
      if (again) return again;
      if (!rights().save) return refused('access-denied');
      if (payload.expected_revision !== state.revision) return conflict('stale-revision');
      const values = valuesAt(payload.revision);
      if (!values) return refused('not-found');
      return remember(payload.client_key, payload, draft(structuredClone(values), {restored_from: payload.revision}));
    },
    'document.publish': (payload) => {
      const again = remembered(payload.client_key, payload);
      if (again) return again;
      if (payload.at && !has('scheduled-publish')) return refused('capability-not-provided');
      if (!rights().publish) return refused('access-denied');
      if (payload.expected_published !== state.published) return conflict('environment-changed');
      if (payload.revision !== state.revision) return conflict('stale-revision');
      for (const language of payload.languages ?? []) {
        if (!state.languages.includes(language)) return refused('unknown-language');
        if (!(language in state.values)) return refused('missing-translation');
      }
      const languages = (payload.languages ?? state.languages).filter((language) => language in state.values);
      return remember(payload.client_key, payload, ok({publication: {...publish(payload.revision, languages), client_key: payload.client_key}}));
    },
    'document.rollback': (payload) => {
      const again = remembered(payload.client_key, payload);
      if (again) return again;
      if (!rights().publish) return refused('access-denied');
      if (payload.expected_published !== state.published) return conflict('environment-changed');
      const from = state.publications.find((one) => one.id === payload.publication);
      if (!from) return refused('not-found');
      return remember(payload.client_key, payload, ok({publication: {...publish(from.revision, from.languages, from.id), client_key: payload.client_key}}));
    },
  };
  return {
    async setup(given) {
      state = {publications: [], drafts: [], published: null, parents: null, ...given, keys: new Map()};
      // 1.1.0: a stored link that a URL parser would take off the host (/\\host, //host) is never answered.
      if (state.target?.parents) state.target = {...state.target, parents: state.target.parents.map(({href, ...parent}) => (href !== undefined && SAFE_HREF.test(href) ? {...parent, href} : parent))};
      for (const one of state.publications) if (one.client_key) state.keys.set(one.client_key, {params: {revision: one.revision, client_key: one.client_key}, answer: ok({publication: one})});
      counter = 100;
    },
    async send(intent, payload) {
      if (!(intent in port.intents)) return refused('unknown-intent');
      const capability = port.intents[intent].capability;
      if (capability && !state.capabilities.includes(capability)) return refused('capability-not-provided');
      if (state.fault === 'session-expired') return refused('session-expired');
      if (state.fault) return {answer: 'unavailable', reason: state.fault, message: `unavailable: ${state.fault}`, retry_after: 30};
      return handlers[intent](payload);
    },
  };
}

test('the kit passes on a reference host in memory, so every case is answerable as written', async () => {
  const report = await runKit(memoryHost());
  const failed = report.results.filter((one) => !one.ok).map((one) => `${one.id}: ${one.failures.join('; ')}`);
  assert.deepEqual(failed, []);
  assert.equal(report.passed, manifest.cases.length);
});

test('the answers of the reference host fit the declared data, and marks never reach a stored value', async () => {
  const host = memoryHost();
  const data = Object.fromEntries(Object.entries(port.data).map(([key, entry]) => [key, compile(entry.schema, `data-${key}`)]));
  for (const kase of cases) {
    await host.setup(structuredClone(kase.given));
    const answer = await host.send(kase.when.intent, structuredClone(kase.when.payload));
    for (const [key, value] of Object.entries(answer.data ?? {})) assert.ok(data[key]?.(value), `${kase.id}: data.${key} ${JSON.stringify(data[key]?.errors)}`);
    for (const document of Object.values(answer.data?.values ?? {})) for (const region of regionsOf(document)) assert.equal(region.extensions?.['simai:area'], undefined, `${kase.id}: no mark in a stored value`);
  }
  assert.ok(findRegion(cases[0].given.values.ru, 'main'));
});

test('the port edition pins its kit, the runner included', () => {
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const lines = [];
  const walk = (directory, prefix = '') => {
    for (const entry of readdirSync(directory, {withFileTypes: true})) {
      if (entry.isDirectory()) walk(join(directory, entry.name), `${prefix}${entry.name}/`);
      else lines.push(`${prefix}${entry.name} ${sha(readFileSync(join(directory, entry.name)))}\n`);
    }
  };
  walk(join(at, 'kit'));
  lines.sort();
  assert.ok(lines.some((line) => line.startsWith('run.mjs ')));
  assert.equal(sha(lines.join('')), port.conformance.sha256);
});

// ---------------------------------------------------------------------------
// Draft 2: the answer schema, and the kit catching the hosts the review named.

const answerOf = compile(port.answer.schema, 'answer');
const watched = (host, seen) => ({
  setup: (given) => host.setup(given),
  async send(intent, payload) { const answer = await host.send(intent, payload); seen.push([intent, answer]); return answer; },
});

test('every answer of the reference host, after steps included, fits the answer schema', async () => {
  const seen = [];
  await runKit(watched(memoryHost(), seen));
  assert.ok(seen.length > cases.length);
  for (const [intent, answer] of seen) assert.ok(answerOf(answer), `${intent}: ${JSON.stringify(answerOf.errors)} ${JSON.stringify(answer).slice(0, 200)}`);
  assert.equal(answerOf({answer: 'conflict', reason: 'stale-revision', current_revision: '8', current: {revision: '8'}}), false, 'a stale-revision conflict carries current.values');
  assert.equal(answerOf({answer: 'refused', reason: 'area_locked'}), false, 'reasons are hyphenated codes, matched exactly');
  assert.equal(answerOf({answer: 'applied', reason: 'invalid'}), false, 'an applied answer carries no reason');
  assert.ok(answerOf({answer: 'unavailable', reason: 'storage-unavailable', retry_after: 30}));
});

// A host that wraps the reference host and changes what it stores.
function altered(change) {
  const host = memoryHost();
  return {
    setup: (given) => host.setup(given),
    send: (intent, payload) => host.send(intent, intent === 'document.save' ? change(structuredClone(payload)) : payload),
  };
}
const failing = async (adapter, ids) => (await runKit(adapter, {only: ids})).results.filter((one) => !one.ok).map((one) => one.id);

test('the kit refuses a host that drops what it does not know (M1)', async () => {
  // Validates against its own registry: unknown node types go, unknown props and extensions keys go.
  const known = (node) => {
    if (node.props) node.props = Object.fromEntries(Object.entries(node.props).filter(([key]) => !key.startsWith('x-') && key !== 'cover'));
    delete node.extensions; delete node.bindings; delete node.presentation;
    for (const [slot, list] of Object.entries(node.slots ?? {})) node.slots[slot] = list.filter((child) => !child.type.startsWith('vendor.')).map(known);
    return node;
  };
  const lossy = altered((payload) => { for (const document of Object.values(payload.values)) if (document) known(document.root); return payload; });
  assert.deepEqual(await failing(lossy, ['save-keeps-unknown-content-through-load-history-and-restore']), ['save-keeps-unknown-content-through-load-history-and-restore']);
});

test('the kit refuses a host that stores a resolved document as replaced areas (M2)', async () => {
  // Strips the marks and stores every region: inherited areas silently become replaced.
  const stripOnly = altered((payload) => {
    for (const document of Object.values(payload.values)) for (const region of regionsOf(document ?? {})) if (region.extensions?.['simai:area']) region.extensions['simai:area'].state = 'replaced';
    return payload;
  });
  const ids = ['save-of-a-resolved-document-keeps-inherited-areas-inherited', 'save-of-an-edited-inherited-area-is-refused'];
  assert.deepEqual(await failing(stripOnly, ids), ids);
});

test('reasons are matched exactly: a host answering area_locked fails', async () => {
  const host = memoryHost();
  const underscored = {setup: (given) => host.setup(given), async send(intent, payload) { const answer = await host.send(intent, payload); return answer.reason ? {...answer, reason: answer.reason.replaceAll('-', '_')} : answer; }};
  assert.deepEqual(await failing(underscored, ['save-into-a-locked-area-is-refused']), ['save-into-a-locked-area-is-refused']);
});

// ---------------------------------------------------------------------------
// Draft 3 (group build 15, Larena's first adapter): the kit catches the hosts it names.

test('the kit refuses a host that stores an empty object as an empty list (draft 3)', async () => {
  const listed = (node) => {
    for (const key of ['props', 'extensions', 'presentation']) if (node[key] && typeof node[key] === 'object' && !Object.keys(node[key]).length) node[key] = [];
    for (const list of Object.values(node.slots ?? {})) list.forEach(listed);
    return node;
  };
  const php = altered((payload) => { for (const document of Object.values(payload.values)) if (document) listed(document.root); return payload; });
  assert.deepEqual(await failing(php, ['save-keeps-empty-objects-where-the-document-has-objects']), ['save-keeps-empty-objects-where-the-document-has-objects']);
});

test('the kit refuses a host that answers published null for an outside publication, or ignores the total (draft 3)', async () => {
  const host = memoryHost();
  const forgetful = {setup: (given) => host.setup({...given, ...(given.published && typeof given.published === 'object' ? {published: null} : {}),
    limits: Object.fromEntries(Object.entries(given.limits ?? {}).filter(([key]) => key !== 'max_total_bytes'))}), send: (intent, payload) => host.send(intent, payload)};
  const ids = ['load-describes-a-publication-made-outside-the-port', 'save-over-the-total-byte-limit-is-refused-for-the-element'];
  assert.deepEqual((await failing(forgetful, ids)).sort(), [...ids].sort());
});

test('draft 3 is named in the port, the schema and the kit', () => {
  assert.ok(port.compatibility.recheck.some((line) => /^draft 3: /u.test(line)));
  assert.ok(schema.$defs.limits.properties.max_total_bytes);
  assert.equal(schema.$defs.outside_publication.properties.id.type, 'null');
  assert.match(port.summary, /template document drawn by the component host/u);
  assert.match(port.data.values.summary, /empty-object-not-kept/u);
  assert.match(port.intents['document.save'].summary, /max-total-bytes/u);
  assert.match(port.answer.summary, /at least 7 days/u);
  assert.match(port.intents['history.list'].summary, /newest of its group/u);
  assert.match(readFileSync(join(released, 'kit/README.md'), 'utf8'), /^# Conformance kit — document host port 1\.0\.3 \(draft 3, valid case documents\)/u);
  assert.match(readFileSync(join(at, 'kit/README.md'), 'utf8'), /^# Conformance kit — document host port 1\.1\.0 \(origin levels\)/u);
});

// GB15-1 (DEV msg-d8ee9b8f): a released edition folder never changes, a draft
// included. 1.0.0 is draft 2 as ui-b654460cad2a released it; draft 3 is 1.0.1.
test('1.0.0 stays draft 2 as released; draft 3 is its own edition 1.0.1', () => {
  const released = join(root, 'src/core/contracts/ports/simai.document-port/1.0.0');
  const old = read(join(released, 'port.json'));
  assert.equal(old.version, '1.0.0');
  assert.doesNotMatch(JSON.stringify(old), /draft 3/u);
  assert.equal(old.conformance.cases, readdirSync(join(released, 'kit/cases')).length);
  assert.equal(port.version, '1.1.0');
  assert.ok(port.conformance.cases > old.conformance.cases);
});

// The admin set's parts (2026-11-22, item DP): 1.0.1 is released, so its
// corrected kit case and diagnostic schema are 1.0.2; 1.0.1 keeps its files and
// a host accepted against it stays valid. The two differ only in the edition's
// own name, that one case and the diagnostic's limit and total.
test('1.0.1 stays as released; the corrected kit and diagnostic are 1.0.2', () => {
  const released = join(root, 'src/core/contracts/ports/simai.document-port/1.0.1');
  const corrected = join(root, 'src/core/contracts/ports/simai.document-port/1.0.2');
  const port = read(join(corrected, 'port.json'));
  const schema = read(join(corrected, 'document-port.schema.json'));
  const old = read(join(released, 'port.json'));
  assert.equal(old.version, '1.0.1');
  assert.equal(old.conformance.cases, port.conformance.cases);
  assert.deepEqual(Object.keys(old.intents), Object.keys(port.intents));
  assert.deepEqual(old.answer.schema, port.answer.schema);
  const before = read(join(released, 'document-port.schema.json')).$defs.diagnostic.properties;
  assert.ok(!('limit' in before) && !('total' in before));
  assert.equal(schema.$defs.diagnostic.properties.limit.type, 'integer');
  assert.equal(schema.$defs.diagnostic.properties.total.type, 'integer');
  const id = 'load-describes-a-publication-made-outside-the-port';
  const was = read(join(released, `kit/cases/${id}.json`));
  const now = read(join(corrected, `kit/cases/${id}.json`));
  assert.equal(was.given.drafts, undefined);
  assert.equal(now.given.drafts[0].revision, '5');
  for (const name of readdirSync(join(corrected, 'kit/cases'))) {
    if (name === `${id}.json` || name === 'unknown-intent-is-refused.json') continue;
    assert.equal(readFileSync(join(corrected, 'kit/cases', name), 'utf8'), readFileSync(join(released, 'kit/cases', name), 'utf8'), name);
  }
});

// sf-editor msg-3fc545c5 (2026-11-27): 1.0.2 is released, so its case documents made valid Composition
// documents are their own edition 1.0.3. The two differ only in the edition's name and the case documents:
// the same cases, intents, answers and schema; the 1.0.2 case files stay byte for byte.
test('1.0.2 stays as released; the Composition-valid case documents are 1.0.3', () => {
  const port = read(join(root, 'src/core/contracts/ports/simai.document-port/1.0.3/port.json'));
  const schema = read(join(root, 'src/core/contracts/ports/simai.document-port/1.0.3/document-port.schema.json'));
  const manifest = read(join(root, 'src/core/contracts/ports/simai.document-port/1.0.3/kit/manifest.json'));
  const cases = loadCases(join(root, 'src/core/contracts/ports/simai.document-port/1.0.3/kit'));
  const released = join(root, 'src/core/contracts/ports/simai.document-port/1.0.2');
  const old = read(join(released, 'port.json'));
  assert.equal(old.version, '1.0.2');
  assert.equal(old.conformance.sha256, 'bda0dcd01824934c4bcebf4e2f4c822fbf82f46d9e345782dd64b319e5c32c27');
  assert.deepEqual(old.intents, port.intents);
  assert.deepEqual(old.answer, port.answer);
  const was = read(join(released, 'document-port.schema.json'));
  assert.deepEqual({...was, $id: undefined, title: undefined, $defs: {...was.$defs, limits: undefined}}, {...schema, $id: undefined, title: undefined, $defs: {...schema.$defs, limits: undefined}});
  assert.deepEqual(read(join(released, 'kit/manifest.json')).cases, manifest.cases);
  const before = loadCases(join(released, 'kit'));
  assert.deepEqual(before.map(({id, intent, capability, summary}) => [id, intent, capability, summary]), cases.map(({id, intent, capability, summary}) => [id, intent, capability, summary]));
  assert.ok(before.some((kase) => JSON.stringify(kase).includes('{"text":')));
  assert.ok(!cases.some((kase) => JSON.stringify(kase).includes('{"text":')));
  assert.ok(!cases.some((kase) => JSON.stringify(kase).includes('"layout.page"')));
});

// ---------------------------------------------------------------------------
// 1.1.0 (owner yes 2026-12-16, q-39185304b9; study docs/studies/document-port-origin-level): a page is
// assembled from parts stored at different levels, and the editor edits one part at a time where it is
// stored. A minor edition: 1.0.3 stays as released and every 1.0.x document, host and editor stays valid.

const releasedPort = read(join(released, 'port.json'));
const releasedSchema = read(join(released, 'document-port.schema.json'));

test('1.0.3 stays as released; 1.1.0 holds its 44 cases byte for byte and only adds', () => {
  assert.equal(releasedPort.version, '1.0.3');
  assert.equal(releasedPort.conformance.sha256, '30cbe9f232c4fcaba527be5a75fa83f94769ebddde23dff6f5e6d4d5bd5924ed');
  assert.equal(releasedPort.conformance.cases, 44);
  const before = read(join(released, 'kit/manifest.json')).cases;
  assert.deepEqual(manifest.cases.slice(0, before.length), before, 'the 1.0.3 cases first, in their order');
  for (const id of before) assert.equal(readFileSync(join(at, 'kit/cases', `${id}.json`), 'utf8'), readFileSync(join(released, 'kit/cases', `${id}.json`), 'utf8'), id);
  assert.equal(manifest.cases.length, 60);
  // Nothing removed: every capability, intent, data key, reason and schema definition of 1.0.3 is in 1.1.0.
  for (const key of ['capabilities', 'intents', 'data']) for (const name of Object.keys(releasedPort[key])) assert.ok(name in port[key], `${key}.${name}`);
  for (const reason of releasedPort.answer.schema.properties.reason.enum) assert.ok(port.answer.schema.properties.reason.enum.includes(reason), reason);
  for (const name of Object.keys(releasedSchema.$defs)) assert.ok(name in schema.$defs, name);
  // Nothing an answer must carry grew: required lists are equal for every 1.0.3 intent and data key.
  for (const [name, intent] of Object.entries(releasedPort.intents)) {
    assert.deepEqual(port.intents[name].answer_data, intent.answer_data, name);
    assert.deepEqual(port.intents[name].payload.required ?? [], intent.payload.required ?? [], name);
    assert.deepEqual(port.intents[name].answers, intent.answers, name);
  }
  for (const [name, entry] of Object.entries(releasedPort.data)) assert.equal(port.data[name].required ?? false, entry.required ?? false, name);
  assert.deepEqual(schema.$defs.target.properties.parents.items.required, ['level', 'ref'], 'a parent still needs only level and ref');
});

test('old 1.0.x hosts and editors: the 1.0.3 kit passes on the 1.1.0 reference host, and its answers fit 1.1.0', async () => {
  const report = await runKit(memoryHost(), {kit: join(released, 'kit')});
  assert.deepEqual(report.results.filter((one) => !one.ok).map((one) => `${one.id}: ${one.failures.join('; ')}`), []);
  assert.equal(report.passed, 44);
  // Every 1.0.3 payload is a valid 1.1.0 payload, and every 1.0.3 answer a valid 1.1.0 answer.
  const host = memoryHost();
  const data = Object.fromEntries(Object.entries(port.data).map(([key, entry]) => [key, compile(entry.schema, `old-data-${key}`)]));
  for (const kase of loadCases(join(released, 'kit'))) {
    if (kase.id !== 'save-refused-as-invalid-changes-nothing' && port.intents[kase.intent]) {
      const validate = compile(port.intents[kase.intent].payload, `old-case-${kase.id}`);
      assert.ok(validate(kase.when.payload), `${kase.id}: ${JSON.stringify(validate.errors)}`);
    }
    await host.setup(structuredClone(kase.given));
    const answer = await host.send(kase.when.intent, structuredClone(kase.when.payload));
    assert.ok(answerOf(answer), `${kase.id}: ${JSON.stringify(answerOf.errors)}`);
    for (const [key, value] of Object.entries(answer.data ?? {})) assert.ok(data[key]?.(value), `${kase.id}: data.${key}`);
  }
});

test('origin-levels: one capability, one intent, one reason; it requires levels', () => {
  const capability = port.capabilities['origin-levels'];
  assert.deepEqual(capability.intents, ['document.open-level']);
  assert.deepEqual(capability.data, ['port', 'same', 'reach']);
  assert.match(capability.summary, /^Requires levels\./u);
  const intent = port.intents['document.open-level'];
  assert.equal(intent.capability, 'origin-levels');
  assert.equal(intent.carries_revision, false, 'opening writes nothing');
  assert.equal(intent.event, 'document-port:open-level');
  assert.deepEqual(intent.payload.required, ['area']);
  assert.deepEqual(Object.keys(intent.payload.properties), ['area'], 'the editor names an area, never a level or a ref');
  const payload = compile(intent.payload, 'open-level-payload');
  assert.ok(payload({area: 'header'}));
  assert.equal(payload({area: 'header', ref: 'site:s1'}), false);
  assert.equal(payload({area: 'Header'}), false);
  assert.equal(payload({}), false);
  assert.deepEqual(intent.answer_data.required, ['target', 'rights']);
  const refusedBranch = port.answer.schema.allOf.find((part) => part.if.properties.answer.const === 'refused');
  assert.ok(refusedBranch.then.properties.reason.enum.includes('level-not-editable'));
  assert.ok(answerOf({answer: 'refused', reason: 'level-not-editable'}));
  assert.equal(answerOf({answer: 'conflict', reason: 'level-not-editable', current_revision: '1', current: {revision: '1', values: {}}}), false, 'level-not-editable is a refusal only');
  assert.equal(releasedPort.answer.schema.properties.reason.enum.includes('level-not-editable'), false);
});

test('rights per parent: rights, changed_by as roles, href as a safe link; all optional in the schema', () => {
  const parent = validator(schema.$defs.target.properties.parents.items, schema.$id);
  assert.ok(parent({level: 'site', ref: 'site:s1'}), 'a 1.0.x parent stays valid');
  assert.ok(parent({level: 'site', ref: 'site:s1', title: 'Site', rights: {save: false, publish: false}, changed_by: [{label: 'Site administrator'}], href: '/admin/site/layout/'}));
  assert.ok(parent({level: 'site', ref: 'site:s1', href: 'https://example.com/admin/layout'}));
  for (const href of ['javascript:alert(1)', '//evil.example/x', 'http://example.com/', 'data:text/html,x', '/admin/ x']) assert.equal(parent({level: 'site', ref: 'site:s1', href}), false, href);
  // A backslash is a slash to a URL parser in http and https, and tabs and line breaks are dropped: each of these
  // would leave the host, so the pattern, the kit runner and the reference host refuse them alike.
  const leaving = ['/\\evil.example/x', '/\\/evil.example', '/\\\\evil.example', '/\t/evil.example', '/\n/evil.example', '/\r/evil.example', 'https://\\evil.example/', '/admin\\..\\x'];
  for (const href of leaving) {
    assert.equal(parent({level: 'site', ref: 'site:s1', href}), false, JSON.stringify(href));
    assert.equal(SAFE_HREF.test(href), false, `run.mjs: ${JSON.stringify(href)}`);
  }
  for (const href of leaving.slice(0, 6)) assert.notEqual(new URL(href, 'https://host.example/page').host, 'host.example', `${JSON.stringify(href)} really leaves`);
  // A percent-encoded backslash stays a path: a URL parser does not decode it.
  for (const href of ['/%5Cevil.example/x', '/%5C%5Cevil.example', '/admin/site/layout/']) {
    assert.ok(parent({level: 'site', ref: 'site:s1', href}), href);
    assert.ok(SAFE_HREF.test(href), `run.mjs: ${href}`);
    assert.equal(new URL(href, 'https://host.example/page').host, 'host.example', href);
  }
  assert.equal(SAFE_HREF.source, schema.$defs.target.properties.parents.items.properties.href.pattern.replaceAll('/', '\\/'), 'run.mjs and the schema hold one pattern');
  assert.equal(parent({level: 'site', ref: 'site:s1', rights: {save: true}}), false, 'rights carries save and publish');
  assert.equal(parent({level: 'site', ref: 'site:s1', changed_by: Array.from({length: 6}, (_, index) => ({label: `Role ${index}`}))}), false, 'five roles at most');
  assert.equal(parent({level: 'site', ref: 'site:s1', changed_by: [{label: 'Editor', email: 'x@example.com'}]}), false, 'a role is a label, nothing else');
  assert.match(schema.$defs.target.properties.parents.items.properties.changed_by.description, /Roles only, never a person's name/u);
  assert.match(port.capabilities['origin-levels'].summary, /changed_by \(roles\)/u);
});

test('the save replace list: optional, closed area names, and refused by name without origin-levels', () => {
  const save = port.intents['document.save'];
  assert.deepEqual(save.payload.required, ['values', 'expected_revision'], 'replace is optional');
  const payload = compile(save.payload, 'save-payload-replace');
  const values = {ru: cases[0].given.values.ru};
  assert.ok(payload({values, expected_revision: '7'}));
  assert.ok(payload({values, expected_revision: '7', replace: []}));
  assert.ok(payload({values, expected_revision: '7', replace: ['header', 'footer']}));
  assert.equal(payload({values, expected_revision: '7', replace: ['header', 'header']}), false);
  assert.equal(payload({values, expected_revision: '7', replace: ['Header']}), false);
  assert.match(save.summary, /inherited-area-replaced-implicitly/u);
  assert.match(save.summary, /Without replace the save is as in 1\.0\.3/u);
  assert.doesNotMatch(save.summary, /the editor marks an area it changed replaced/u, 'the 1.0.3 rule is turned around');
});

// The two-port case the neutral kit cannot drive: «Изменить шапку» saves the header at the site.
function twoLevels({siteRights = {save: true, publish: false}} = {}) {
  const kase = cases.find(({id}) => id === 'open-level-answers-the-origin-target-and-rights');
  const given = structuredClone(kase.given);
  given.target.parents[1].rights = siteRights;
  return given;
}

test('a save at the opened level changes the resolved page; the page keeps its revision and value', async () => {
  const host = memoryHost();
  await host.setup(twoLevels());
  const opened = await host.send('document.open-level', {area: 'header'});
  assert.equal(opened.answer, 'applied');
  assert.equal(opened.data.port.id, 'simai.document-port');
  assert.deepEqual(opened.data.reach, {pages: 12});
  assert.equal(opened.data.target.ref, 'site:s1');
  assert.deepEqual(opened.data.target.parents, [], 'the site has no parents');
  const site = await opened.data.port.send('document.load', {});
  assert.equal(site.answer, 'applied');
  assert.equal(site.data.revision, '40');
  const values = structuredClone(site.data.values);
  for (const [language, word] of [['ru', 'Новая шапка'], ['en', 'New header']]) findRegion(values[language], 'header').slots.default[0].data.content[0].value = word;
  const saved = await opened.data.port.send('document.save', {values, expected_revision: '40'});
  assert.equal(saved.answer, 'applied');
  assert.equal(saved.data.revision, '41');
  const stale = await opened.data.port.send('document.save', {values, expected_revision: '40'});
  assert.equal(stale.answer, 'conflict', 'the opened level has its own revision');
  const page = await host.send('document.load', {});
  assert.equal(page.data.revision, '7', 'the page element did not move');
  assert.equal(findRegion(page.data.values.ru, 'header'), null, 'the page value still inherits the header');
  const header = findRegion(page.data.resolved.ru, 'header');
  assert.equal(header.slots.default[0].data.content[0].value, 'Новая шапка');
  assert.deepEqual(header.extensions['simai:area'], {origin: 'site', origin_ref: 'site:s1', state: 'inherited', locked: false});
});

test('the opened level checks again: rights false in target.parents means the opened port refuses the write', async () => {
  const host = memoryHost();
  await host.setup(twoLevels({siteRights: {save: false, publish: false}}));
  const opened = await host.send('document.open-level', {area: 'footer'});
  assert.equal(opened.answer, 'applied');
  assert.equal(opened.data.rights.save, false);
  const site = await opened.data.port.send('document.load', {});
  const saved = await opened.data.port.send('document.save', {values: site.data.values, expected_revision: site.data.revision});
  assert.deepEqual([saved.answer, saved.reason], ['refused', 'access-denied']);
});

test('the kit refuses hosts that get origin-levels wrong', async () => {
  // Ignores replace: the implicit replacement is stored, and a host without the capability takes it.
  const ignoring = altered((payload) => { delete payload.replace; return payload; });
  assert.deepEqual((await failing(ignoring, ['save-with-replace-refuses-an-implicit-replacement', 'save-with-replace-without-origin-levels-is-refused-by-name'])).sort(),
    ['save-with-replace-refuses-an-implicit-replacement', 'save-with-replace-without-origin-levels-is-refused-by-name']);
  // Opens the level the editor names, or always this element: the origin is the host's to find.
  const host = memoryHost();
  const here = {setup: (given) => host.setup(given), async send(intent, payload) {
    const answer = await host.send(intent, payload);
    return intent === 'document.open-level' && answer.answer === 'applied' ? {answer: 'applied', data: {target: {level: 'page', ref: 'page:/about/team/'}, rights: {save: true, publish: true}, same: true}} : answer;
  }};
  assert.deepEqual(await failing(here, ['open-level-answers-the-origin-target-and-rights']), ['open-level-answers-the-origin-target-and-rights']);
  // Leaves the parents' rights out.
  const bare = memoryHost();
  const rightless = {setup: (given) => bare.setup({...given, target: {...given.target, parents: (given.target.parents ?? []).map(({level, ref, title}) => ({level, ref, ...(title ? {title} : {})}))}}), send: (intent, payload) => bare.send(intent, payload)};
  assert.deepEqual(await failing(rightless, ['load-gives-rights-on-every-parent-with-origin-levels']), ['load-gives-rights-on-every-parent-with-origin-levels']);
  // Trusts an open-level payload that names a ref.
  const trusting = memoryHost();
  const lax = {setup: (given) => trusting.setup(given), send: (intent, payload) => trusting.send(intent, intent === 'document.open-level' ? {area: payload.area} : payload)};
  assert.deepEqual(await failing(lax, ['open-level-payload-with-a-ref-is-refused-invalid']), ['open-level-payload-with-a-ref-is-refused-invalid']);
  // Passes a stored link through as it is: /\\host leaves the host (desk return B1).
  const plain = memoryHost();
  const passing = {setup: (given) => plain.setup(given), async send(intent, payload) {
    const answer = await plain.send(intent, payload);
    if (intent === 'document.load' && answer.answer === 'applied') answer.data = {...answer.data, target: {...answer.data.target, parents: answer.data.target.parents.map((one, index) => (index === 0 ? {...one, href: '/\\evil.example/x'} : one))}};
    return answer;
  }};
  assert.deepEqual((await failing(passing, ['load-gives-no-parent-link-that-leaves-the-host', 'load-gives-rights-on-every-parent-with-origin-levels'])).sort(),
    ['load-gives-no-parent-link-that-leaves-the-host', 'load-gives-rights-on-every-parent-with-origin-levels'], 'the runner checks every answer, not only the link case');
  // Refuses a name in replace that it need not replace (the executor's no-op choice, now pinned).
  const picky = memoryHost();
  const strict = {setup: (given) => picky.setup(given), send: (intent, payload) => (intent === 'document.save' && (payload.replace ?? []).some((name) => !Object.values(payload.values).some((document) => findRegion(document, name)))
    ? {answer: 'refused', reason: 'invalid', message: 'replace names an area the save does not carry'} : picky.send(intent, payload))};
  assert.deepEqual(await failing(strict, ['save-with-replace-naming-an-area-it-does-not-carry-changes-nothing']), ['save-with-replace-naming-an-area-it-does-not-carry-changes-nothing']);
  // Takes a clear of an inherited area as no replacement: the footer is hidden for this page without its name.
  const clearing = memoryHost();
  const lenient = {setup: (given) => clearing.setup(given), send: (intent, payload) => clearing.send(intent, intent === 'document.save' && payload.replace && !payload.replace.includes('footer') && JSON.stringify(payload.values).includes('"r-footer"') ? {...payload, replace: [...payload.replace, 'footer']} : payload)};
  assert.deepEqual(await failing(lenient, ['save-with-replace-clearing-an-inherited-area-needs-its-name']), ['save-with-replace-clearing-an-inherited-area-needs-its-name']);
});
