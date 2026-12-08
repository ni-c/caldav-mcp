import { XMLParser } from 'fast-xml-parser';

import { assertNoDoctype, PARSER_OPTIONS } from '../src/dav-xml.js';

/**
 * Whether fast-xml-parser reads a DTD in a document, observed rather than
 * inferred: every DOCTYPE the parser acts on goes through
 * `DocTypeReader.prototype.readDocType`, so that is where it is counted.
 *
 * Imported by path because the package does not export the class. Node
 * resolves it to the same module the parser uses; `test/property.test.ts`
 * checks the probe sees a plain DOCTYPE, so a copy that never fires would
 * fail there instead of passing everything.
 */
const { default: DocTypeReader } = (await import(
  new URL(
    '../node_modules/fast-xml-parser/src/xmlparser/DocTypeReader.js',
    import.meta.url
  ).href
)) as {
  default: { prototype: { readDocType: (...args: unknown[]) => unknown } };
};

let dtdReads = 0;
const readDocType = DocTypeReader.prototype.readDocType;
DocTypeReader.prototype.readDocType = function (
  this: unknown,
  ...args: unknown[]
): unknown {
  dtdReads += 1;
  return readDocType.apply(this, args);
};

/** The production options, with entity expansion as the guard assumes off. */
const parser = new XMLParser(PARSER_OPTIONS);

/** Whether the parser enters its DTD reader anywhere in `xml`. */
export function readsDtd(xml: string): boolean {
  dtdReads = 0;
  try {
    parser.parse(xml);
  } catch {
    // Malformed input is fine; only the reader being reached counts.
  }
  return dtdReads > 0;
}

/** Whether the guard lets `xml` through. */
export function passesGuard(xml: string): boolean {
  try {
    assertNoDoctype(xml, 'a probe');
    return true;
  } catch {
    return false;
  }
}
