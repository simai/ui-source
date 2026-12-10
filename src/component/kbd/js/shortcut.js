// A key combination as a `shortcut` setting writes it: the one notation, its
// parser, its formatter and its matching live in core since core.runtime
// 1.82.0 (core/js/shortcuts/keys.mjs, beside the page's registry
// SF.shortcuts). This module keeps the names every host imports (sf-button,
// sf-input, sf-search, sf-tooltip, sf-menu-context, the tooltip component and
// the kbd route) and gives core's own functions: there is one table of key
// glyphs and one reading of a combination in the Framework.
export {
  ariaKeyShortcuts,
  formatShortcut,
  isApplePlatform,
  isCharacterShortcut,
  isCommandShortcut,
  isEditableTarget,
  isNotation,
  matchesShortcut,
  parseShortcut,
  parseShortcuts,
  resolveKeys,
  shortcutCaps,
  shortcutId,
  shortcutView,
} from '../../../core/js/shortcuts/keys.mjs';
