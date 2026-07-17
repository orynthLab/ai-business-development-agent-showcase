// Implements docs/08-google-sheet-crm.md's Tags rules: comma-separated in
// the sheet cell, case-insensitive comparison (Decision 12), the AI must
// never remove an existing tag, and duplicates collapse to one instance
// preserving the casing of whichever occurrence was seen first.

/** Parses a "Tags" cell (comma-separated) into a list, trimming and dropping empties. */
export function parseTags(cell: string): string[] {
  return cell
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
}

/** Serializes a tag list back into the sheet's comma-separated cell format. */
export function serializeTags(tags: string[]): string {
  return tags.join(', ');
}

/**
 * Merges incoming tags into the existing list: case-insensitive dedup,
 * existing tags (and their casing) are never altered or removed, and a
 * new tag is only appended if no case-insensitive match already exists.
 */
export function mergeTags(existingTags: string[], incomingTags: string[]): string[] {
  const merged = [...existingTags];
  const seen = new Set(existingTags.map((tag) => tag.toLowerCase()));

  for (const tag of incomingTags) {
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      merged.push(tag);
      seen.add(key);
    }
  }

  return merged;
}
