// Generated from component.json by scripts/generate-component-files.mjs; do not edit.
const sfProgressScaleMeta = {
  "tag": "sf-progress-scale",
  "source": "src/smart/progress-scale/component.json",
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
        "1",
        "2",
        "3"
      ],
      "default": "1",
      "description": "The step of the size ladder: the segments' height and the size of the value text grow with it (4 px segments at 1/3 and 1/2, 8 at 1 and 2, 12 at 3). 1 is the default."
    },
    "line": {
      "kind": "enum",
      "values": [
        "",
        "1/2",
        "1",
        "2"
      ],
      "default": "",
      "description": "Takes the text line of this form size, for a table cell or a row of fields, so the row keeps its control height."
    },
    "value": {
      "kind": "custom",
      "valueType": "number",
      "default": 0,
      "minimum": 0,
      "maximum": 100,
      "description": "How much is done, in per cent from 0 to 100; clamped. Lights the segments the value reaches; with steps, the steps."
    },
    "steps": {
      "kind": "custom",
      "valueType": "number",
      "minimum": 2,
      "maximum": 10,
      "description": "A level of N (owner decision C185 (5)): the scale draws this many steps, 2 to 10, and lights the steps the value reaches, rounded down (80 of 5 steps lights 4). Unset, the scale draws ten and shows the percent under the track. Set, the value reads «4 из 5» (or value-text, a level's word) at the end of the row, and aria-valuemax and aria-valuenow count steps."
    },
    "show-text": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "true",
      "description": "Shows the value after the segments: the percentage, or with steps the level («4 из 5»). On by default; false leaves the value to the screen reader alone."
    },
    "status": {
      "kind": "enum",
      "values": [
        "",
        "neutral",
        "info",
        "success",
        "warning",
        "error"
      ],
      "default": "",
      "description": "What the value reports, in the shared status vocabulary (owner decision C131 (1)). Empty, the default, draws the theme's primary; neutral is grey, as in sf-dot and sf-badge; info, success, warning and error their roles. The word this component used before, primary, is still accepted and means the default. With warning-at or error-at the scale takes the more serious of this status and the threshold the value reached."
    },
    "warning-at": {
      "kind": "custom",
      "valueType": "number",
      "minimum": 0,
      "maximum": 100,
      "description": "A threshold in per cent: from this value on, the component is a warning by itself (a disk 83 % full of a warning-at 80). The page sets the threshold; the component only compares. Unset, no threshold."
    },
    "error-at": {
      "kind": "custom",
      "valueType": "number",
      "minimum": 0,
      "maximum": 100,
      "description": "A threshold in per cent: from this value on, the component is an error by itself (a disk 83 % full of a warning-at 80). The page sets the threshold; the component only compares. Unset, no threshold. Above warning-at when both are set."
    },
    "meter": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "The value is an amount within a known range (a quota used, a disk filled), not a task's progress: role meter instead of progressbar (owner decision C131 (7)). A meter always has a value, so it is never indeterminate. The look does not change. The name is final (owner decision C138)"
    },
    "label": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The accessible name of the scale: what it measures. Without it the host's aria-label names the scale."
    },
    "value-text": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The value as people say it («3 из 5 файлов»), read by a screen reader instead of the percentage or the level, and shown in the level's place with steps."
    },
    "aria-label": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The accessible name when there is no label; label wins when both are set."
    },
    "tone": {
      "kind": "enum",
      "values": [
        "",
        "neutral",
        "info",
        "success",
        "warning",
        "error"
      ],
      "default": "",
      "description": "Legacy name for status, still honoured. See contracts/public-api-axes.json."
    }
  }
};

export {sfProgressScaleMeta};
export default sfProgressScaleMeta;
