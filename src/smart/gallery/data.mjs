// sf-gallery over an sf.data source (migration plan step D3; core/js/data/
// follow.mjs): each record with a picture (the image role: a file or url
// field) becomes a <figure slot="slide"> with its <img> and caption, given to
// the gallery's slide slot as a page's own pictures are. Pure but for the
// document it is handed: Node tests run it with a small fake.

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

export const galleryData = Object.freeze({
  draw({element}, view) {
    const doc = element.ownerDocument;
    const slides = view.items.map(slideOf).filter(Boolean);
    element.setSlot('slide', ...slides.map((slide) => figureOf(slide, doc)));
  },
});
