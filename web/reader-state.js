'use strict';
// Device-local reading positions; this file has no network or DOM dependencies.
class ReaderPositionState {
  constructor(storage, key) {
    this.storage = storage; this.key = key; this.tab = 'today';
    this.dates = {today:null, editions:null}; this.positions = new Map();
    try {
      const value = JSON.parse(storage?.getItem(key) || 'null');
      if (!value || value.version !== 1) return;
      if (this.validTab(value.tab)) this.tab = value.tab;
      for (const tab of ['today', 'editions']) if (this.validDate(value.dates?.[tab])) this.dates[tab] = value.dates[tab];
      for (const entry of (Array.isArray(value.positions) ? value.positions : []).slice(-70)) {
        if (!Array.isArray(entry) || !this.validKey(entry[0])) continue;
        const position = this.clean(entry[1]); if (position) this.positions.set(entry[0], position);
      }
    } catch (_) { /* Storage can be blocked or contain an older/invalid record. */ }
  }
  validTab(tab) {return ['today', 'editions', 'saved'].includes(tab);}
  validDate(date) {return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);}
  validKey(key) {return typeof key === 'string' && (key === 'saved' || /^(today|editions):\d{4}-\d{2}-\d{2}$/.test(key));}
  viewKey(tab, date) {return tab === 'saved' ? 'saved' : `${tab}:${date}`;}
  clean(value) {
    if (!value || !Number.isFinite(value.y) || value.y < 0 || value.y > 1e7) return null;
    return {y:value.y, rail:Number.isFinite(value.rail) && value.rail >= 0 ? Math.min(value.rail, 1e7) : 0,
      anchor:typeof value.anchor === 'string' ? value.anchor.slice(0, 1000) : '',
      offset:Number.isFinite(value.offset) ? Math.max(-1e7, Math.min(value.offset, 1e7)) : 0};
  }
  position(tab, date) {const value = this.positions.get(this.viewKey(tab, date)); return value ? {...value} : null;}
  record(tab, date, value) {
    const key = this.viewKey(tab, date), position = this.clean(value);
    if (!this.validTab(tab) || !this.validKey(key) || !position) return;
    this.positions.delete(key); this.positions.set(key, position);
    while (this.positions.size > 70) this.positions.delete(this.positions.keys().next().value);
    this.persist();
  }
  select(tab, date) {
    if (!this.validTab(tab)) return;
    this.tab = tab;
    if (tab !== 'saved' && this.validDate(date)) this.dates[tab] = date;
    this.persist();
  }
  persist() {
    try {this.storage?.setItem(this.key, JSON.stringify({version:1, tab:this.tab, dates:this.dates, positions:[...this.positions]}));}
    catch (_) { /* In-memory positions still work when persistent storage is unavailable. */ }
  }
}
if (typeof module !== 'undefined' && module.exports) module.exports = ReaderPositionState;
else globalThis.ReaderPositionState = ReaderPositionState;
