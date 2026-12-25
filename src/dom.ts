// The page's markup is fixed (index.html), so a missing id is a bug: fail loudly at startup.
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing from index.html`);
  return el as T;
}

// Same rule for lookups inside known markup and for canvas contexts.
export function need<T>(el: T | null, msg: string): T {
  if (el == null) throw new Error(msg);
  return el;
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** For text that may come from a level file and still has to go through innerHTML or an attribute. */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ENTITIES[c]);
