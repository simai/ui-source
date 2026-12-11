import {html, nothing} from "lit";
import "./default.css";

// The frame of the feed, drawn in the component's light DOM like every Smart
// component: a document stylesheet does not cross a shadow boundary, and the
// entries a host draws carry their own classes from the page's sheets.
//
// Three names, deliberately different: the scrolling region («Лента», or the
// host's label), the log inside it («Записи») and the announcer, which has
// none. Two «Записи» in a row tell a screen reader nothing.
//
// The column is one node the component owns and keeps (see index.js); lit
// places it once and leaves it alone, so prepending history and redrawing an
// entry never move the scroll anchor.
//
// An empty feed shows the empty slot, or sf-empty-state no-data (C120):
// index.js emptyState() decides which. A feed with no entries yet shows,
// in the same place, its loading sign while the first page is on its way
// (sf-empty-state processing, inline: the spinner and «Загружаю записи») or
// the failure of its first read (index.js blankState()).
//
// The two buttons sit in wrappers that are hidden instead of the buttons: a
// Smart button's host is display: contents, and `hidden` on it does nothing.
export function renderListFeedTemplate(context) {
    const {component} = context;
    return html`
        <div
                class="sf-list-feed ${context.blank ? "sf-list-feed--empty" : ""}"
                role="region"
                aria-busy=${context.loading ? "true" : nothing}
                aria-label=${context.regionLabel}
                tabindex="0"
                @scroll=${() => component.onScroll()}
        >
            <div class="sf-list-feed__earlier" ?hidden=${!context.hasMore}>
                <sf-button
                        appearance="ghost"
                        scheme="on-surface"
                        size="1/2"
                        icon="expand_less"
                        text=${context.earlierText}
                        ?disabled=${context.loadingEarlier}
                        data-action="earlier"
                        @click=${() => component.requestEarlier()}
                ></sf-button>
            </div>
            <div class="sf-list-feed__empty" ?hidden=${!context.empty}>
                ${context.emptyContent ?? (context.empty
                    ? html`<sf-empty-state kind="no-data" size="1/2" heading=${context.emptyHeading}></sf-empty-state>`
                    : nothing)}
            </div>
            ${context.loading
                ? html`<div class="sf-list-feed__empty sf-list-feed__loading"><sf-empty-state kind="processing" layout="inline" size="1/2"
                        text=${context.loadingText}></sf-empty-state></div>`
                : context.failure
                    ? html`<div class="sf-list-feed__empty sf-list-feed__failure"><sf-empty-state kind=${context.failure.kind} size="1/2"
                            heading=${context.failure.heading || nothing} text=${context.failure.text || nothing}
                            .actions=${context.failure.actions}
                            @sf-empty-state-action=${(event) => component.onStateAction(event)}></sf-empty-state></div>`
                    : nothing}
            ${context.column}
            <div class="sf-list-feed__jump" hidden>
                <sf-button-icon
                        appearance="tonal"
                        scheme="on-surface"
                        size="1"
                        radius="rounded"
                        icon="arrow_downward"
                        data-action="latest"
                        title=${context.latestLabel}
                        aria-label=${context.latestLabel}
                        @click=${() => component.scrollToLatest({focus: true})}
                ></sf-button-icon>
            </div>
            <div class="sf-list-feed__announcer sr-only" aria-live="polite"></div>
        </div>
    `;
}
