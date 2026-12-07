// A node written in markup as the entry shape sf-tree reads (the camelCase
// fields are the shape both have always used). Shared by sf-tree and
// sf-tree-item without either bundle carrying the other's element.
export function isTreeItemNode(node) {
  return (
    node?.nodeType === Node.ELEMENT_NODE &&
    node?.tagName?.toLowerCase?.() === 'sf-tree-item'
  );
}

function getDirectLabel(node) {
  return Array.from(node?.childNodes || [])
    .filter((child) => !isTreeItemNode(child))
    .map((child) => child.textContent || '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function readIcon(value) {
  if (value === 'false') return false;
  return value && value !== 'true' ? value : '';
}

function readFlag(node, name) {
  return node.hasAttribute(name) && node.getAttribute(name) !== 'false';
}

export function treeItemNodeToData(node) {
  if (typeof node?.toTreeItemData === 'function') {
    return node.toTreeItemData();
  }

  const children = Array.from(node?.children || [])
    .filter(isTreeItemNode)
    .map(treeItemNodeToData);

  return {
    label:
      node.getAttribute('label') ||
      node.getAttribute('text') ||
      node.getAttribute('title') ||
      getDirectLabel(node),
    href: node.getAttribute('href') || '',
    target: node.getAttribute('target') || '',
    rel: node.getAttribute('rel') || '',
    type: node.getAttribute('kind') || node.getAttribute('type') || '',
    value: node.getAttribute('value') || '',
    open: node.hasAttribute('open') && node.getAttribute('open') !== 'false',
    selected: node.hasAttribute('selected') && node.getAttribute('selected') !== 'false',
    active: node.hasAttribute('active') && node.getAttribute('active') !== 'false',
    disabled: node.hasAttribute('disabled') && node.getAttribute('disabled') !== 'false',
    hasChildren: node.hasAttribute('has-children') && node.getAttribute('has-children') !== 'false',
    openIcon: node.getAttribute('open-icon') || '',
    closedIcon: node.getAttribute('closed-icon') || '',
    // A name, or false for none (C102); absent or true: chosen.
    icon: readIcon(node.getAttribute('icon')),
    note: node.getAttribute('note') || '',
    hint: node.getAttribute('hint') || '',
    mark: readFlag(node, 'mark'),
    more: readFlag(node, 'more'),
    hidden: readFlag(node, 'hidden'),
    error: readFlag(node, 'error'),
    chevronOpenIcon: node.getAttribute('chevron-open-icon') || '',
    chevronClosedIcon: node.getAttribute('chevron-closed-icon') || '',
    openLabel: node.getAttribute('open-label') || '',
    closeLabel: node.getAttribute('close-label') || '',
    children,
  };
}
