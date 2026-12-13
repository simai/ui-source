// Generated from component.json by scripts/generate-component-files.mjs; do not edit.
const sfSkeletonMeta = {
  "tag": "sf-skeleton",
  "source": "src/smart/skeleton/component.json",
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
        "1/7",
        "1/6",
        "1/5",
        "1/4",
        "1/3",
        "1/2",
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7"
      ],
      "default": "1",
      "description": "The step of the size ladder the placeholder stands for: a line of text takes the step's line height, its bar as tall as the text's capitals (12 px in a 24 px line at 1); circle, square and rounded without a width or height of their own are the square box of that step (an sf-avatar or an sf-button of the same size; below 1/3 the text size)."
    },
    "width": {
      "kind": "custom",
      "valueType": "string",
      "default": "100%",
      "description": "Each shape's width, a comma-separated list applied in turn and repeated: a percentage, a size token a0-a9 or b0-b9, or var(--sf-...); other values are ignored. Default 100%."
    },
    "height": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Each shape's height, a comma-separated list applied in turn and repeated: a percentage, a size token a0-a9 or b0-b9, or var(--sf-...); other values are ignored. Empty: the size step's height. A type=\"icon\" shape takes neither."
    },
    "count": {
      "kind": "custom",
      "valueType": "integer",
      "default": 1,
      "minimum": 1,
      "maximum": 20,
      "description": "How many shapes to draw, 1 to 20, one under another. Several lines of text with one width end in a short line, 60 %, as a paragraph does."
    },
    "animation": {
      "kind": "enum",
      "values": [
        "pulse",
        "wave",
        "none"
      ],
      "default": "pulse",
      "description": "The motion while it waits: pulse (the default, the whole placeholder breathes), wave (a highlight runs across) or none. Under reduced motion nothing moves."
    },
    "kind": {
      "kind": "enum",
      "values": [
        "text",
        "circle",
        "square",
        "rounded"
      ],
      "default": "text",
      "description": "What shape the placeholder takes: a line of text, a circle, a square or a rounded block."
    },
    "type": {
      "kind": "enum",
      "values": [
        "",
        "icon"
      ],
      "default": "",
      "description": "type=\"icon\" marks a placeholder that stands in for an icon; it combines with any kind. Not a legacy name for kind (see contracts/public-api-axes.json), so it has no removal date."
    },
    "items": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Attributes for each shape in turn, one group per shape separated by |, pairs by commas: «data-row=1,aria-label=x|data-row=2». Only aria-* and data-* attributes are set; the list repeats when there are more shapes."
    },
    "variant": {
      "kind": "enum",
      "values": [
        "text",
        "circle",
        "square",
        "rounded"
      ],
      "default": "text",
      "description": "Legacy name for kind, still honoured. See contracts/public-api-axes.json."
    }
  }
};

export {sfSkeletonMeta};
export default sfSkeletonMeta;
