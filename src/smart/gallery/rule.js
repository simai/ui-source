// Generated from component.json by scripts/generate-component-files.mjs; do not edit.
SF.RuleLoader['cl-gallery'] = {
  tags: ['sf-gallery'],
  regex: /data-sf-gallery(?:\s|=|>|$)/,
  type: 'smart',
  mode: 'smart',
  js: true,
  css: true,
  relation: [
    { name: 'cl-button-icon' },
    { name: 'cl-button-close' },
    { name: 'figure' },
    { name: 'checkbox' },
    // The loading sign and the failure of the first read (1.6.0, owner decision C120 (3), (5)):
    // sf-empty-state processing, and its error with «Повторить», no access or the host's sentence.
    { name: 'cl-empty-state', lazy: true },
  ],
};
