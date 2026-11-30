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
