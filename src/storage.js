// localStorage throws when storage is blocked (privacy settings, sandboxed iframes); the game must still boot.

export function readStored(key) {
  try {
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

export function writeStored(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (_) {}
}

// A stored JSON array of strings; anything else (corrupt or hand-edited) counts as empty.
export function readStoredList(key) {
  try {
    const list = JSON.parse(readStored(key) || '[]');
    return Array.isArray(list) ? list.filter((v) => typeof v === 'string') : [];
  } catch (_) {
    return [];
  }
}
