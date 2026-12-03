/**
 * Session record of asset paths the client could not play (Req 6.1).
 * Returns a new set; paths are only ever added, never removed, during a session.
 */
export function markUnavailable(set: ReadonlySet<string>, path: string): ReadonlySet<string> {
  if (set.has(path)) return set;
  const next = new Set(set);
  next.add(path);
  return next;
}

/** Unavailable-set key the client adds when browser speech fails for a DJ item (ai-dj-tts Req 10.3). */
export function speechUnavailableKey(itemId: string): string {
  return `speech:${itemId}`;
}
