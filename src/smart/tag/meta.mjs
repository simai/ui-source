// Generated from component.json by scripts/generate-component-files.mjs; do not edit.
const sfTagMeta = {
  "tag": "sf-tag",
  "source": "src/smart/tag/component.json",
  "attributes": {
    "template": {
      "kind": "custom",
      "valueType": "string",
      "default": "default",
      "description": "Template name."
    },
    "root-class": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Framework utility classes for the visible root."
    },
    "root-style": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Inline style declarations set on the root element the component draws, custom properties included."
    },
    "kind": {
      "kind": "enum",
      "values": [
        "checkbox",
        "icon",
        "default",
        "color",
        "avatar"
      ],
      "default": "default",
      "description": "What the tag carries: nothing but its label (default, the plain tag, as the class twin starts: owner decision C280), a checkbox (the filter toggle, written explicitly), an icon, a colour or an avatar. The compatibility input quantity is still accepted and means default. Until 2027-01-01 a tag without kind that a page uses as a toggle (its change listened to, or in an sf-tag-group that selects) keeps toggling and is noted in SF.deprecations."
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
      "description": "What the tag reports, in the shared status vocabulary, for a tag a person presses or removes (interactive or closable): the same hue as the badge of that status. On a tag that is neither, the status draws the tonal badge of that status instead (owner decision C140 (6)). Leave it empty for a tag that reports nothing."
    },
    "appearance": {
      "kind": "enum",
      "values": [
        "default",
        "outline",
        "ghost",
        "surface"
      ],
      "default": "default",
      "description": "Visual appearance, read from the neutral alpha ramp and separate from kind: outline keeps a faint fill and a hairline edge, ghost keeps nothing until it is hovered. surface is outline's former name until 2027-01-01 (journal value-tag-appearance-surface-to-outline; C15 retired the word) and draws the same. Only the neutral kinds take it, because a status tag carries its meaning in its colour."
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
      "default": "1/2",
      "description": "Framework size token: sets the label text and the default spacing."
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
      "description": "Takes the text line of this form size as an inline tag one size down, for a table cell, so the row keeps its control height. Overrides size and inline."
    },
    "height": {
      "kind": "enum",
      "values": [
        "low",
        "default",
        "high",
        "highest"
      ],
      "default": "default",
      "description": "The tag's height (owner decision C27, as sf-button): the size's tightness steps -- low, default, high, highest, the size's usual step and its neighbours on the height ladder -- through the class sf-tag--height-<height> of component.tags (none for default). A value outside the list reads as default."
    },
    "spacing": {
      "kind": "enum",
      "values": [
        "compact",
        "normal",
        "comfortable",
        "spacious"
      ],
      "default": "normal",
      "description": "Deprecated until 2027-01-01 (journal attribute-tag-spacing-to-height): the former name of height. compact, comfortable and spacious draw as low, high and highest; height wins when both are given."
    },
    "inline": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "Sit on the text line of another control: no block padding, a flush label, and a remove button the height of the line. The host may publish --sf-tag--line."
    },
    "overflow": {
      "kind": "enum",
      "values": [
        "truncate",
        "wrap"
      ],
      "default": "truncate",
      "description": "What a label longer than the tag may be does (owner decision 2026-12-26, option B; one name with sf-button's and sf-list-description's overflow, C301 (2)): truncate (the default) keeps it on one line, cuts it with an ellipsis and says it whole in a tooltip; wrap breaks it over as many lines as it takes, for a long value where the height is free, as a record's field on a phone. The picture, the count and the cross stay centred, the width cap stays. A word wider than the tag breaks with a hyphen where the browser has a dictionary for the page's language."
    },
    "text": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Visible tag label."
    },
    "href": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The address the tag leads to: the tag is one native link, with no check mark and no cross, its label underlined on hover (owner decision C145 (6)). A relative address is kept; with a scheme only http, https, mailto and tel"
    },
    "key": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The tag's id in sf-tag-group (its selected and selected-ids); empty: the tag's text"
    },
    "count": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "The text of the count after the label: a number or a capped one such as 99+"
    },
    "icon": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Decorative Framework icon name."
    },
    "color-class": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Framework semantic background utility for the color marker."
    },
    "color": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "A colour from data for kind color: a hue of the static palette by name (red, teal, violet...) or a hex colour, drawn in the palette hue nearest it, never as the raw colour. The tag shows it as a dot of the point step before the label (8 on the default 1/2 tag) and stays neutral (owner decision C145 (7))"
    },
    "avatar-image-url": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Avatar image URL; the visible text remains the accessible label."
    },
    "avatar-text": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Avatar initials fallback."
    },
    "avatar-status": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Reserved avatar status value for compatible templates."
    },
    "disabled": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "Disable interactive toggle and close actions."
    },
    "closable": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "Absent: removable for the icon, color and avatar kinds, not for checkbox and default; present, it says so for any kind"
    },
    "interactive": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "Render the label as a button next to the remove action, for tags that open something (for example a filter chip menu); ignored for checkbox tags. An interactive tag without kind is never a toggle, also in an sf-tag-group that selects or with a change listener."
    },
    "close-label": {
      "kind": "custom",
      "valueType": "string",
      "description": "Accessible name of the remove action. Defaults to the tag's name in the words of sf-input-lookup's chips: Remove Moscow, or Удалить Москва on a Russian page (runtime remove-named); a tag with no text or aria-label says Remove, Удалить"
    },
    "active": {
      "kind": "boolean",
      "values": [
        "true",
        "false"
      ],
      "default": "false",
      "description": "A checkbox tag is chosen; the tag toggles it and reports it with change"
    },
    "aria-label": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Optional accessible name override for a selectable tag."
    },
    "type": {
      "kind": "custom",
      "valueType": "string",
      "default": "",
      "description": "Legacy name that answered both questions from one list: a content word reaches kind, a status word reaches status. See contracts/public-api-axes.json."
    }
  }
};

export {sfTagMeta};
export default sfTagMeta;
