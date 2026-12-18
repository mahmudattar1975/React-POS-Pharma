// Multi-term "AND" search helpers shared by POS and catalogue screens.
// Split on any whitespace run (leading/trailing/multiple spaces collapse),
// lowercase once here so callers can match against a pre-lowercased haystack.
export function splitSearchTerms(query: string): string[] {
  return query.trim().split(/\s+/).filter((t) => t.length > 0).map((t) => t.toLowerCase());
}

/** True when every term appears as a substring of the (already lowercased) haystack. Empty query matches. */
export function matchesAllTerms(haystackLower: string, query: string): boolean {
  return splitSearchTerms(query).every((term) => haystackLower.includes(term));
}
