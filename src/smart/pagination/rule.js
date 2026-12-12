// Generated from component.json by scripts/generate-component-files.mjs; do not edit.
SF.RuleLoader['cl-pagination'] = {
  tags: ['sf-pagination'],
  type: 'smart',
  mode: 'smart',
  js: true,
  relation: [
    { name: 'pagination' },
    { name: 'cl-button' },
    { name: 'cl-checkbox' },
    { name: 'cl-dropdown' },
    { name: 'cl-button-icon' },
    { name: 'cl-bulk-actions' },
    { name: 'cl-input' },
    { name: 'cl-list-item' },
    { name: 'cl-spinner' },
    // The loading sign and the failure of the first read of the pagination's own source (1.11.0, owner decision C120 (3), (5)),
    // drawn only then: lazy, so a page with a pagination does not load the empty state's sheets for it.
    { name: 'cl-empty-state', lazy: true },
    { name: 'cl-icon' },
    { name: 'cl-menu-context' },
    { name: 'cl-progress-bar' },
  ],
};
