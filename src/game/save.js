/**
 * 存档：localStorage 持久化（键 lanxi_save_v1），不可用时退化为内存存档。
 */
export const SAVE_KEY = 'lanxi_save_v1';

function storage() {
  try {
    if (typeof localStorage === 'undefined') return null;
    localStorage.setItem('__lanxi_probe', '1');
    localStorage.removeItem('__lanxi_probe');
    return localStorage;
  } catch { return null; }
}

export function hasSave() {
  const st = storage();
  if (!st) return false;
  try { return !!st.getItem(SAVE_KEY); } catch { return false; }
}

export function saveState(state) {
  const payload = JSON.stringify({ ...state, savedAt: Date.now() });
  const st = storage();
  if (!st) { memory = payload; return { ok: true, memory: true }; }
  try { st.setItem(SAVE_KEY, payload); return { ok: true }; } catch { memory = payload; return { ok: true, memory: true }; }
}

export function loadState() {
  const st = storage();
  let raw = null;
  try { raw = st ? st.getItem(SAVE_KEY) : memory; } catch { raw = memory; }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !data.party) return null;
    return data;
  } catch { return null; }
}

export function clearSave() {
  const st = storage();
  try { if (st) st.removeItem(SAVE_KEY); } catch { /* ignore */ }
  memory = null;
}

let memory = null;
