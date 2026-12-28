// One reading of the page for every element that asks about its own size
// (core.runtime 1.109.1). A size read after a write makes the browser lay the
// page out at once, so elements that read and write each in its turn cost one
// layout of the whole page an element: 20 rows of sf-reference-link, 78
// layouts, 0.87 s (Larena 1.7.145). Asked here, all of them are read at the
// start of the next frame and only then written: one layout, however many.
//
// Every bundle that measures carries its own copy of this module, so the queue
// lives on the shared global.

function shared() {
  const SF = (globalThis.SF = globalThis.SF || {});
  const internal = SF.__internal || (SF.__internal = {});
  return (internal.measurePass ||= {jobs: new Map(), frame: 0});
}

// One element that throws stops no other: its error is told to the page.
function told(error) {
  if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
  else console.error(error);
}

function run(pass) {
  pass.frame = 0;
  const jobs = [...pass.jobs.values()];
  // Asked while this pass runs is asked for the next frame.
  pass.jobs.clear();
  const writes = [];
  for (const {read, write} of jobs) {
    try {
      const answer = read();
      if (answer !== undefined) writes.push(() => write(answer));
    } catch (error) {
      told(error);
    }
  }
  for (const write of writes) {
    try {
      write();
    } catch (error) {
      told(error);
    }
  }
}

/**
 * Reads and writes with everyone else, at the start of the next frame.
 * `key` stands for the question: asked again before the frame, it is read once.
 * `read` answers from the page and writes nothing to it; undefined leaves the
 * page as it is, anything else is handed to `write`.
 */
export function measureTogether(key, read, write) {
  const pass = shared();
  pass.jobs.set(key, {read, write});
  if (!pass.frame) pass.frame = requestAnimationFrame(() => run(pass));
}

/** The question is asked no more: its element left the page. */
export function forgetMeasure(key) {
  shared().jobs.delete(key);
}
