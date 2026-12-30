// Whether a file is a product's code or data that somebody stored, for
// sf-upgrade.mjs. A name the journal holds only in stored data (`held_in:
// "stored-data"`) leaves the code like any other and stays in the data, so the
// file has to say which it is:
//
// - 'data': a JSON file that declares a format of stored documents; a JSON,
//   HTML or Markdown file in a folder of fixtures, snapshots, dumps, backups,
//   archives, exports or tests, in the cases of a kit, or named so
//   (page.snapshot.html, page.bak.html).
// - 'unsure': any other JSON file -- settings, a manifest and a saved page look
//   alike; a script or a page of a test, which may write the old name on
//   purpose. A person decides.
// - 'code': the rest, templates, scripts, markup, sheets and texts.
const DATA = /(?:^|\/)(?:__)?(?:fixtures?|snapshots?|dumps?|backups?|test[-_]?data|tests)(?:__)?\//iu;
const DATA_ONLY = /(?:^|\/)(?:exports?|archives?|kit\/cases)\//iu;
const DATA_NAME = /\.(?:snapshot|snap|fixture|dump|export|backup|bak)\.[a-z]+$/iu;
const TEST = /(?:^|\/)(?:tests?|specs?)\/|[.-](?:test|spec)\.[a-z]+$|Test\.php$/u;

// `declares` answers whether the text declares a format of stored documents.
export function storedKind(path, declares) {
  const file = path.replaceAll('\\', '/');
  const json = /\.json$/iu.test(file);
  if (json && declares()) return 'data';
  if (/\.(?:json|html?|md)$/iu.test(file) && (DATA.test(file) || DATA_ONLY.test(file) || DATA_NAME.test(file))) return 'data';
  return json || DATA.test(file) || TEST.test(file) ? 'unsure' : 'code';
}
