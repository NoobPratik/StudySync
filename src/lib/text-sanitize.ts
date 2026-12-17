/**
 * PostgreSQL text columns cannot store U+0000 — doing so fails with
 * `invalid byte sequence for encoding "UTF8": 0x00`. Uploaded files can
 * contain NULs (UTF-16 text decoded as UTF-8, mislabelled binaries, malformed
 * PDFs), so scrub them before any string is handed to Prisma.
 *
 * SQLite tolerates NULs, which is why this only surfaces in the Docker/Postgres
 * deployment.
 */
export function stripNulBytes(value: string): string {
  return value.replace(/\u0000/g, "");
}

export function stripNulBytesOrNull(
  value: string | null | undefined,
): string | null {
  return value == null ? null : stripNulBytes(value);
}

/**
 * Normalizes extracted PDF/DOCX/PPTX text so LaTeX/math PDFs do not leak
 * Private-Use-Area box glyphs, replacement characters, PDF extensible bracket
 * fragments (), or dozens of empty lines inside matrices into AI prompts.
 */
export function cleanExtractedDocumentText(value: string): string {
  const cleaned = stripNulBytes(value)
    .replace(/\r\n?/g, "\n")
    .replace(/\u00A0/g, " ")
    // Remove replacement char, Private Use Area glyphs (boxes), zero-width chars, and non-whitespace controls
    .replace(/[\uFFFD\uE000-\uF8FF\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    // PDF extensible delimiter glyphs used for tall brackets/braces in math PDFs
    .replace(/[\u239B-\u23B3\u23A1-\u23AE]/g, " ")
    // Collapse horizontal whitespace per line and strip trailing spaces
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line, idx, arr) => {
      // Collapse consecutive empty lines completely inside pages; preserve single separator before [Page N] / [Slide N]
      if (line.length > 0) return true;
      const next = arr[idx + 1] ?? "";
      const prev = arr[idx - 1] ?? "";
      return /^\[(?:Page|Slide)\s+\d+\]/i.test(next) && prev.length > 0;
    })
    .join("\n")
    .trim();

  return cleaned;
}
