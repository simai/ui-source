import { html, nothing } from 'lit';
import { createInlineSpinner } from '../../../../component/spinner/js/_spinner-draw';

function createIcon(name) {
  if (!name) return nothing;

  return html`
    <span class="sf-badge-icon-container flex content-main-center items-center">
      <i class="sf-icon flex content-main-center items-center" aria-hidden="true">${name}</i>
    </span>
  `;
}

export function renderBadgeTemplate(context) {
  const normalizedIconPosition = String(context.iconPosition || 'start').toLowerCase();
  const isIconEnd = ['right', 'end'].includes(normalizedIconPosition);
  const leftIconName = context.iconStart ?? (context.iconLeft || (context.drawnIcon && !isIconEnd ? context.drawnIcon : ''));
  const rightIconName = context.iconEnd ?? (context.iconRight || (context.drawnIcon && isIconEnd ? context.drawnIcon : ''));

  // A run state always has a shape, so it is not told by colour alone: at the
  // icon's place the mark stands in for no icon, an emptied icon-start included.
  const drawIcon = (name, isMarkPlace) => {
    if (name || !isMarkPlace || !context.activity) return createIcon(name);
    return context.activitySpinner
      ? createInlineSpinner({className: 'sf-badge-spinner'})
      : createIcon(context.drawnIcon);
  };

  const leftIconContent = context.component?.hasSlotContent?.('icon-start')
    ? context.component.getSlotContent('icon-start')
    : context.component?.hasSlotContent?.('icon-left')
    ? context.component.getSlotContent('icon-left')
    : drawIcon(leftIconName, !isIconEnd);

  const rightIconContent = context.component?.hasSlotContent?.('icon-end')
    ? context.component.getSlotContent('icon-end')
    : context.component?.hasSlotContent?.('icon-right')
    ? context.component.getSlotContent('icon-right')
    : drawIcon(rightIconName, isIconEnd);

  const hasTextSlot = context.component?.hasSlotContent?.('text');
  const hasTextContent = hasTextSlot || String(context.drawnText ?? '').length > 0;
  const hasAccessibleLabel = String(context.ariaLabel || '').length > 0;
  const textContent = hasTextSlot
    ? context.component.getSlotContent('text')
    : context.drawnText;
  // Icon-only needs something to show: with no icon the text stays visible.
  // compact is its dated alias (owner decision C134: compact means density
  // only); the shim maps the attribute and the property onto icon-only.
  const isIconOnly = Boolean(context.iconOnly) && (leftIconContent !== nothing || rightIconContent !== nothing);
  // A figure -- one character and no icon, a single-figure count -- stays
  // round in either side room: its side room is the block padding, so the
  // size's height is its width.
  const isFigure = !hasTextSlot
    && leftIconContent === nothing && rightIconContent === nothing
    && [...String(context.drawnText ?? '').trim()].length === 1;

  const value = valuePart(context, hasAccessibleLabel);
  // overflow="wrap" (owner decision 2026-12-26): the text wraps inside the
  // badge. A name and value pair stays one line (C317), and an icon alone or
  // a figure has no text to wrap.
  const wraps = context.overflow === 'wrap' && value === nothing && hasTextContent && !isIconOnly && !isFigure;

  const classes = [
    'sf-badge',
    `sf-badge--${context.appearance ?? context.type}`,
    // One colour name, as the styles expect: the run state's role, the status
    // or the colour role (the component's paintedScheme).
    `sf-badge--${context.paintedScheme}`,
    // A colour from the static palette (owner decision C411): the class
    // sf-badge--<hue>; the sheet lets a status win over it.
    context.hue ? `sf-badge--${context.hue}` : '',
    `sf-badge--size-${context.size}`,
    context.line ? `sf-badge--line-${context.line}` : '',
    // The class sf-badge--icon-only, and until 2027-01-01 its former name
    // sf-badge--compact beside it, so a page selector that reached it still
    // does (journal class-badges-compact-to-icon-only).
    isIconOnly ? 'sf-badge--icon-only sf-badge--compact' : '',
    context.tight ? 'sf-badge--tight' : '',
    isFigure ? 'sf-badge--figure' : '',
    wraps ? 'sf-badge--wrap' : '',
    // A word wider than the badge breaks with a hyphen, measured by the
    // element (watchHyphens).
    wraps && context.hyphens ? 'sf-badge--hyphens' : '',
    // Inline: a badge is as wide as its text. As a block-level flex box it
    // filled whatever held it -- every status in a table cell was a bar the
    // width of the column.
    'inline-flex',
    'flex-row',
    'flex-nowrap',
    'content-main-center',
    'items-center',
    context.rootClass,
  ].filter(Boolean);

  // Without a value the template is the one it always was, character for
  // character, so the drawn markup (Lit's part markers included) is
  // byte-identical to 1.6.x.
  if (value === nothing) return html`
    <span
      class=${classes.join(' ')}
      style=${context.rootStyle || nothing}
      aria-hidden=${!hasTextContent && !hasAccessibleLabel ? 'true' : nothing}
    >
      ${hasAccessibleLabel ? html`<span class="sr-only">${context.ariaLabel}</span>` : nothing}
      ${leftIconContent}
      ${hasTextContent
        ? html`
            <span
              class=${`sf-badge-text-container flex items-center${isIconOnly ? ' sr-only' : ''}`}
              aria-hidden=${hasAccessibleLabel ? 'true' : nothing}
            >
              <span class="sf-badge-text">${textContent}</span>
            </span>
          `
        : nothing}
      ${rightIconContent}
    </span>
  `;

  return html`
    <span
      class=${classes.join(' ')}
      style=${context.rootStyle || nothing}
      aria-hidden=${!hasTextContent && !hasAccessibleLabel ? 'true' : nothing}
    >
      ${hasAccessibleLabel ? html`<span class="sr-only">${context.ariaLabel}</span>` : nothing}
      ${leftIconContent}
      ${hasTextContent
        ? html`
            <span
              class=${`sf-badge-text-container flex items-center${isIconOnly ? ' sr-only' : ''}`}
              aria-hidden=${hasAccessibleLabel ? 'true' : nothing}
            >
              <span class="sf-badge-text">${textContent}</span>
            </span>
          `
        : nothing}
      ${rightIconContent}${value}
    </span>
  `;
}

// Name and value (owner decisions C317-C319): after the name a divider and the
// value, in the same badge. The divider is hidden from assistive technology
// and a visually hidden word stands before the value, so the badge reads
// «sf-wizard, версия 1.5.3». Without a value (attribute or slot) nothing is
// added, and the badge is drawn exactly as before.
function valuePart(context, hasAccessibleLabel) {
  const hasValueSlot = context.component?.hasSlotContent?.('value');
  const valueText = String(context.valueText ?? '');
  if (!hasValueSlot && !valueText.length) return nothing;
  const content = hasValueSlot ? context.component.getSlotContent('value') : valueText;
  return html`<span class="sf-badge-divider" aria-hidden="true"></span><span class="sf-badge-value" aria-hidden=${hasAccessibleLabel ? 'true' : nothing}><span class="sf-badge-value-label sr-only">, ${context.valueLabel} </span>${content}</span>`;
}
