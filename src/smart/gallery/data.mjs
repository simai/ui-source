// sf-gallery over an sf.data source (migration plan step D3; core/js/data/
// follow.mjs): each record with a picture (the image role: a file or url
// field) becomes a <figure slot="slide"> with its <img> and caption, given to
// the gallery's slide slot as a page's own pictures are. While the first
// page is on its way the gallery shows its loading sign; a first read that
// fails with nothing shown is the gallery's failure (load-failed:
// «Повторить» when the source is unavailable, no access when forbidden, the
// host's sentence for any other refusal), never an empty gallery. Pure but
// for the document it is handed: Node tests run it with a small fake.

/** What a tile shows: {id, src, alt, caption}, or null for a record without a picture. */
export function slideOf(item) {
  if (!item?.src) return null;
  const caption = item.caption ?? item.description ?? '';
  return {id: item.id, src: item.src, alt: item.label ?? '', caption};
}

/** The <figure> a slide is drawn from. */
export function figureOf(slide, doc) {
  const figure = doc.createElement('figure');
  figure.setAttribute('slot', 'slide');
  figure.setAttribute('data-sf-record', slide.id);
  const image = doc.createElement('img');
  image.setAttribute('src', slide.src);
  image.setAttribute('alt', slide.alt);
  image.setAttribute('loading', 'lazy');
  figure.append(image);
  if (slide.caption) {
    const caption = doc.createElement('figcaption');
    caption.textContent = slide.caption;
    figure.append(caption);
  }
  return figure;
}

// The failure state of a first read; an element without load-failed (an
// older one) only ends its loading.
function failedFirst(element, failure) {
  if (typeof element.loadFailed === 'function') element.loadFailed(failure);
  else if (element.loading) element.loading = false;
}

// Whether the gallery shows pictures already (the page's own, or drawn).
const hasSlides = (element) => (typeof element.getSlotContent === 'function' ? element.getSlotContent('slide') : element.slides)?.length > 0;

export const galleryData = Object.freeze({
  start({element}) {
    // The first page is on its way: the loading sign, not an empty gallery.
    if (!hasSlides(element)) element.loading = true;
  },
  // Nothing shown and the read failed: the failure state.
  empty({element}, failure) {
    failedFirst(element, failure);
  },
  failed(ctx) {
    if (!ctx.shown()) failedFirst(ctx.element, ctx.failure());
  },
  events: {
    // «Повторить» of the failure state: the same query once more.
    retry(ctx) {
      ctx.retry();
    },
  },
  draw({element}, view) {
    const doc = element.ownerDocument;
    const slides = view.items.map(slideOf).filter(Boolean);
    element.setSlot('slide', ...slides.map((slide) => figureOf(slide, doc)));
  },
});
