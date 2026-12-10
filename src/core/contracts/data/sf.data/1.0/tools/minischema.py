"""A small JSON Schema 2020-12 validator, standard library only.

Covers the keywords the SIMAI Framework Data Format (sf.data) schemas use: type, enum, const, pattern,
minLength, minimum, minItems, maxItems, required (with split() giving each error's pointer), properties, additionalProperties,
propertyNames, items, allOf, anyOf, oneOf, not, if/then/else, $ref (same file and
sibling file). Anything else is ignored. It exists so that any server author
can run the kit with python3 alone.
"""
import json
import pathlib
import re

_TYPES = {
    'object': lambda v: isinstance(v, dict),
    'array': lambda v: isinstance(v, list),
    'string': lambda v: isinstance(v, str),
    'integer': lambda v: isinstance(v, int) and not isinstance(v, bool),
    'number': lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    'boolean': lambda v: isinstance(v, bool),
    'null': lambda v: v is None,
}


def _ecma(pattern):
    """ECMA-262 $ never matches before a trailing newline; Python's does unless written \\Z."""
    return pattern[:-1] + r'\Z' if pattern.endswith('$') and not pattern.endswith('\\$') else pattern


class Validator:
    def __init__(self, folder):
        self.folder = pathlib.Path(folder)
        self.docs = {}

    def _doc(self, name):
        if name not in self.docs:
            self.docs[name] = json.loads((self.folder / name).read_text())
        return self.docs[name]

    def _resolve(self, ref, base):
        file, _, pointer = ref.partition('#')
        file = file or base
        node = self._doc(file)
        for part in [p for p in pointer.split('/') if p]:
            node = node[part.replace('~1', '/').replace('~0', '~')]
        return node, file

    def validate(self, value, file):
        errors = []
        self._check(value, self._doc(file), file, '', errors)
        return errors

    def _check(self, v, s, base, at, errors):
        if s is True or s == {}:
            return
        if s is False:
            errors.append(f'{at or "/"}: not allowed')
            return
        if '$ref' in s:
            target, file = self._resolve(s['$ref'], base)
            self._check(v, target, file, at, errors)
        t = s.get('type')
        if t is not None:
            types = t if isinstance(t, list) else [t]
            if not any(_TYPES[x](v) for x in types):
                errors.append(f'{at or "/"}: expected {"/".join(types)}')
                return
        if 'const' in s and v != s['const']:
            errors.append(f'{at or "/"}: must be {s["const"]!r}')
        if 'enum' in s and v not in s['enum']:
            errors.append(f'{at or "/"}: {v!r} not in {s["enum"]}')
        if isinstance(v, str):
            if 'pattern' in s and not re.search(_ecma(s['pattern']), v):
                errors.append(f'{at or "/"}: {v!r} does not match {s["pattern"]}')
            if len(v) < s.get('minLength', 0):
                errors.append(f'{at or "/"}: too short')
        if _TYPES['number'](v) and 'minimum' in s and v < s['minimum']:
            errors.append(f'{at or "/"}: below {s["minimum"]}')
        if isinstance(v, list):
            if len(v) < s.get('minItems', 0):
                errors.append(f'{at or "/"}: fewer than {s["minItems"]} items')
            if 'maxItems' in s and len(v) > s['maxItems']:
                errors.append(f'{at or "/"}: more than {s["maxItems"]} items')
            if 'items' in s:
                for i, item in enumerate(v):
                    self._check(item, s['items'], base, f'{at}/{i}', errors)
        if isinstance(v, dict):
            for name in s.get('required', []):
                if name not in v:
                    errors.append(f'{at or "/"}: missing {name}')
            props = s.get('properties', {})
            for name, item in v.items():
                if 'propertyNames' in s:
                    self._check(name, s['propertyNames'], base, f'{at}/{name}(name)', errors)
                if name in props:
                    self._check(item, props[name], base, f'{at}/{name}', errors)
                elif 'additionalProperties' in s:
                    self._check(item, s['additionalProperties'], base, f'{at}/{name}', errors)
        for sub in s.get('allOf', []):
            self._check(v, sub, base, at, errors)
        if 'anyOf' in s and not any(self._ok(v, sub, base) for sub in s['anyOf']):
            errors.append(f'{at or "/"}: matches none of anyOf')
        if 'oneOf' in s and sum(self._ok(v, sub, base) for sub in s['oneOf']) != 1:
            errors.append(f'{at or "/"}: must match exactly one of oneOf')
        if 'not' in s and self._ok(v, s['not'], base):
            errors.append(f'{at or "/"}: matches a forbidden form')
        if 'if' in s:
            branch = 'then' if self._ok(v, s['if'], base) else 'else'
            if branch in s:
                self._check(v, s[branch], base, at, errors)

    @staticmethod
    def split(error):
        """(pointer, message) of one error string; pointer is a JSON Pointer into the value."""
        at, _, msg = error.partition(': ')
        at = at.split('(name)')[0]
        if msg.startswith('missing '):
            at = ('' if at == '/' else at) + '/' + msg[len('missing '):]
        return ('' if at == '/' else at), msg

    def _ok(self, v, s, base):
        errors = []
        self._check(v, s, base, '', errors)
        return not errors
