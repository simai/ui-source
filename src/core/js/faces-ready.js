// WebKit never sends the document's loadingdone: a face that comes there is told
// by document.fonts.ready alone, a new promise for each load. The load starts
// when the words are laid out, so an owner asks after each fit; one promise is
// asked once.
const asked = new WeakMap();

export function onFacesReady(owner, call) {
  const ready = globalThis.document?.fonts?.ready;
  if (!ready?.then || asked.get(owner) === ready) return;
  asked.set(owner, ready);
  ready.then(() => { if (owner.isConnected) call(); });
}
