// Browser storage that never throws (private mode, sandboxed frames, full quota).
const wrap = (area) => ({
  get(k) { try { return window[area].getItem(k); } catch { return null; } },
  set(k, v) { try { window[area].setItem(k, v); } catch { /* keep going without storage */ } },
  del(k) { try { window[area].removeItem(k); } catch { /* ignore */ } },
});
export const local = wrap("localStorage");
export const session = wrap("sessionStorage");
