/** Low-data mode: no moving parts and no large pictures. Follows the phone's own data saver unless the member says otherwise. */
const LOW_KEY = "ajo-low-data";
export function lowData() {
  try {
    const saved = localStorage.getItem(LOW_KEY);
    if (saved !== null) return saved === "1";
  } catch {
    // no storage: fall through to what the phone says
  }
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return c?.saveData === true;
}
export function applyLowData(on = lowData()) {
  document.documentElement.classList.toggle("low-data", on);
}
export function setLowData(on: boolean) {
  try {
    localStorage.setItem(LOW_KEY, on ? "1" : "0");
  } catch {
    // only this visit, then
  }
  applyLowData(on);
}
