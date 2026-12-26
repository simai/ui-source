// Generated from component.json by scripts/generate-component-files.mjs; do not edit.
const sfBadgeMeta = {
  "tag": "sf-badge",
  "source": "src/smart/badge/component.json",
  "attributes": {
    "template": {
      "kind": "custom",
      "valueType": "string",
      "default": "default",
      "description": "Template variant name for SfBaseElement external templates."
    },
    "root-class": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Classes added to the root element the component draws."
    },
    "root-style": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Inline style declarations set on the root element the component draws, custom properties included."
    },
    "size": {
      "kind": "enum",
      "values": [
        "1/3",
        "1/2",
        "1"
      ],
      "default": "1/3",
      "description": "The step of the size ladder: the badge's height, text and icon. 1/3, the default, fits a list row or a table cell; 1/2 a row of size 2; 1 beside a page title."
    },
    "line": {
      "kind": "enum",
      "values": [
        "",
        "1/2",
        "1",
        "2",
        "text"
      ],
      "default": "",
      "description": "Takes the text line of this form size, for a table cell or a row of fields, so the row keeps its control height. text takes the line of the text it stands beside: the text's own size and line height, inherited, no block padding, so a count in a contents entry, a tab or a list row is as high as that row's line and one figure is a circle (owner decision C95 point 6)."
    },
    "appearance": {
      "kind": "enum",
      "values": [
        "main",
        "tonal",
        "outline"
      ],
      "default": "tonal",
      "description": "How the badge looks: tonal (the default, a calm fill of its colour), outline (a mark beside a title: a version, a type), or main, the filled look, which belongs to the attention count alone (with status error). main with any other colour draws tonal; that spelling is noted in SF.deprecations until 2027-01-01 (owner decision C140)."
    },
    "scheme": {
      "kind": "enum",
      "values": [
        "neutral",
        "primary",
        "secondary",
        "tertiary",
        "on-surface"
      ],
      "default": "neutral",
      "description": "Which semantic colour the badge takes. A status word given here still works and reaches the status axis."
    },
    "status": {
      "kind": "enum",
      "values": [
        "",
        "info",
        "success",
        "warning",
        "error"
      ],
      "default": "",
      "description": "What the badge reports, in the shared status vocabulary. The word this component used before, danger, is still accepted and means error."
    },
    "hue": {
      "kind": "enum",
      "values": [
        "",
        "red",
        "orange",
        "amber",
        "yellow",
        "lime",
        "green",
        "teal",
        "cyan",
        "sky",
        "blue",
        "indigo",
        "violet",
        "purple",
        "pink",
        "brown",
        "gray"
      ],
      "default": "",
      "description": "A colour from the static palette for a badge whose colour comes from data -- a section, a tag, a choice in a table cell (owner decision C411): one of the sixteen hues draws the class sf-badge--<hue>, the hue's tone 50 at the fill step 24 under the text --sf-on-surface, the same in light and dark. Empty: the colour role or the status decides. A status wins over a hue, and the outline look keeps its own colours. --sf-badge-background-color and --sf-badge-color still win."
    },
    "activity": {
      "kind": "enum",
      "values": [
        "",
        "running",
        "waiting",
        "done",
        "stopped",
        "failed",
        "paused",
        "queued"
      ],
      "default": "",
      "description": "Where a run stands: running draws a spinner in the icon's place, waiting (needs a person's input), done, stopped, failed, paused (stopped and will go on) and queued (in a queue) an icon of their own, each with its word and colour role. Wins over status and scheme for the icon, the text and the colour; text and icon override it."
    },
    "icon-only": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "Shows the icon alone, for a tight list row; the text stays as the accessible name and the box closes to a square. Needs an icon to show: without one the text stays visible. The appearance is untouched. The former boolean compact still draws it until 2027-01-01 (owner decision C134: compact means density only; each use noted in SF.deprecations, journal attribute-badge-compact-to-icon-only)."
    },
    "tight": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "Keeps a narrow side room, for dense places: a table, a counter, a chip in a row -- --sf-space-1/3, one space step under the default --sf-space-1/2 (8 · 4 compact · 8 phone; BG-9: the room is a space step, no longer the button's text inset)."
    },
    "overflow": {
      "kind": "enum",
      "values": [
        "truncate",
        "wrap"
      ],
      "default": "truncate",
      "description": "What a text longer than the badge may be does (owner decision 2026-12-26, option B; one name with sf-button's and sf-list-description's overflow, C301 (2)): truncate (the default) keeps it on one line and cuts it with an ellipsis; wrap breaks it over as many lines as it takes, for a long value where the height is free, as a record's field on a phone. A short badge is drawn the same either way; one that wraps keeps the round end of one line at its corners. A word wider than the badge breaks with a hyphen where the browser has a dictionary for the page's language. A badge with a value (value) stays on one line."
    },
    "text": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The badge's words. Empty: the activity's own word, or none. The text slot takes markup in its place."
    },
    "value": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "A second text after the name, behind a thin divider in the same badge: «sf-wizard | 1.5.3», a key and its value (owner decision C317). The pair never breaks: a long name truncates and the value does not. Without it the badge is drawn as before. The slot value takes markup in its place. The property value stays the badge's state object; it carries this text under value."
    },
    "value-label": {
      "kind": "custom",
      "valueType": "string",
      "description": "The word a screen reader says before the value, visually hidden: the badge reads «text, value-label value» («sf-wizard, версия 1.5.3»). Empty: the word of the page's language («значение», «value»)."
    },
    "icon": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "An icon shortcut drawn at icon-position, start by default. Empty: the activity's own icon, or none. icon-start and icon-end name each side directly and win over it."
    },
    "icon-start": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The icon before the text, by name. Wins over icon; an empty icon-start leaves the start without the icon of icon. The icon-start slot takes markup in its place."
    },
    "icon-end": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The icon after the text, by name. Wins over icon; an empty icon-end leaves the end without the icon of icon. The icon-end slot takes markup in its place."
    },
    "icon-position": {
      "kind": "enum",
      "values": [
        "start",
        "end"
      ],
      "default": "start",
      "description": "Which side the icon of the icon setting stands on: start (the default) or end."
    },
    "aria-label": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The accessible name, said in place of the visible text, which is then hidden from screen readers. Without it and without text the badge is decorative and hidden from them."
    },
    "type": {
      "kind": "enum",
      "values": [
        "main",
        "tonal",
        "outline"
      ],
      "default": "tonal",
      "description": "Legacy name for appearance, still honoured. See contracts/public-api-axes.json."
    },
    "icon-left": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Dated alias of icon-start until 2026-12-01."
    },
    "icon-right": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Dated alias of icon-end until 2026-12-01."
    },
    "compact": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "Dated alias of icon-only until 2027-01-01 (owner decision C134: compact means density only), still honoured and noted in SF.deprecations."
    }
  }
};

export {sfBadgeMeta};
export default sfBadgeMeta;
