// main.ts — Release Notes From Real Life (make.fun, program/v1)
//
// Reads entry.txt sitting next to this file, enforces the competition
// gate, and writes the line byte-identical to
// $MAKEFUN_OUTPUT_DIR/entry.txt (default /output/entry.txt).
//
// Gate (from the kit's competition.yaml / RULES.txt):
//   /output/entry.txt is UTF-8 text of 1 to 160 characters, not only
//   white space. The entry is one single changelog line, so this program
//   additionally refuses a leading BOM, any control character, any line
//   break, and leading or trailing white space. Length is counted in
//   Unicode code points, not UTF-16 code units or bytes, so an astral
//   character (emoji, etc.) counts as one character, matching the gate.
//
// The program reads the output file back after writing and refuses to
// exit cleanly unless the bytes match exactly. It is deterministic,
// uses only the Node 22 standard library, and touches no network.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_CHARS = 160;
const ENTRY_NAME = "entry.txt";

// The entry lives next to this script. The grader runs with its working
// directory at / and /bot mounted read-only, so a path relative to the
// current working directory would be wrong; resolve from this file.
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SOURCE_PATH = join(SCRIPT_DIR, ENTRY_NAME);

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

// Count Unicode code points (one per astral character), not UTF-16 units.
function countCodePoints(text: string): number {
  let count = 0;
  for (const _ch of text) count += 1;
  return count;
}

function validateText(text: string): void {
  // Reject a leading byte-order mark: it would silently change the
  // first character the judge reads.
  if (text.startsWith("\uFEFF")) {
    fail("entry starts with a byte-order mark (U+FEFF)");
  }
  // Reject every control character (including \n, \r, \t): the entry is
  // one single line of plain text. Also reject the Unicode noncharacters
  // U+FFFE and U+FFFF, which a strict UTF-8 decoder still accepts but
  // which are not real text and would read as garbage to the judge.
  for (const ch of text) {
    const code = ch.codePointAt(0) as number;
    if (code < 0x20 || code === 0x7f || code === 0xfffe || code === 0xffff) {
      fail(
        `entry contains a forbidden character U+${code.toString(16).toUpperCase().padStart(4, "0")}`,
      );
    }
  }
  const length = countCodePoints(text);
  if (length < 1) fail("entry is empty");
  if (length > MAX_CHARS) {
    fail(`entry is ${length} characters, over the ${MAX_CHARS} limit`);
  }
  if (text.trim().length === 0) fail("entry is only white space");
  if (text !== text.trim()) {
    fail("entry has leading or trailing white space");
  }
}

function main(): void {
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const outputPath = join(outputDir, ENTRY_NAME);

  let sourceBytes: Buffer;
  try {
    sourceBytes = readFileSync(SOURCE_PATH);
  } catch {
    fail(`cannot read ${SOURCE_PATH}`);
  }

  // Reject a leading UTF-8 BOM by its bytes: TextDecoder strips a BOM
  // on decode, so checking the decoded text alone would never see it.
  if (
    sourceBytes.length >= 3 &&
    sourceBytes[0] === 0xef &&
    sourceBytes[1] === 0xbb &&
    sourceBytes[2] === 0xbf
  ) {
    fail("entry.txt starts with a UTF-8 byte-order mark");
  }

  // Strict UTF-8 decode: a fatal decoder rejects overlong forms, lone
  // surrogates and any other invalid byte sequence instead of silently
  // substituting U+FFFD.
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(sourceBytes);
  } catch {
    fail("entry.txt is not valid UTF-8");
  }

  validateText(text);

  // Re-encode from the decoded text and require the round trip to be
  // byte-identical: the file must contain exactly this text, nothing
  // extra (no trailing newline, no BOM bytes).
  const encoded = new TextEncoder().encode(text);
  if (!Buffer.from(encoded).equals(sourceBytes)) {
    fail("entry.txt round-trip mismatch: file bytes differ from the decoded text");
  }

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(outputPath, sourceBytes);
  // The grader reads /output as another user: the file must be readable
  // by anyone.
  chmodSync(outputPath, 0o644);

  // Read the output back and refuse a clean exit unless the bytes match
  // exactly.
  const written = readFileSync(outputPath);
  if (!written.equals(sourceBytes)) {
    fail("verification failed: output bytes differ from entry.txt");
  }

  console.log(
    `wrote ${countCodePoints(text)} characters to ${outputPath} (verified byte-identical)`,
  );
}

main();
