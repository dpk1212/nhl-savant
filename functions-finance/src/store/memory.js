'use strict';

const fs = require('fs');
const path = require('path');

const copy = (v) => JSON.parse(JSON.stringify(v));

/** Holds everything in memory. Used by the tests and as the base of the local file store. */
class MemoryStore {
  constructor() {
    this.state = {}; this.markets = new Map(); this.trades = new Map(); this.prices = new Map(); this.health = {};
  }

  async loadState(name) { return this.state[name] ? copy(this.state[name]) : null; }

  async saveState(name, value) { this.state[name] = copy(value); }

  async upsertMarkets(rows) {
    for (const row of rows) this.markets.set(row.cid, { ...(this.markets.get(row.cid) || {}), ...row });
  }

  /** Saves trades not already saved. A trade is never overwritten. Returns how many were new. */
  async addTrades(rows) {
    let created = 0;
    for (const { id, ...doc } of rows) {
      if (this.trades.has(id)) continue;
      this.trades.set(id, doc); created++;
      this.onTrade(id, doc);
    }
    return created;
  }

  async putPrices(id, doc) { this.prices.set(id, doc); this.onPrices(id, doc); }

  async bumpHealth(day, stats) {
    const h = (this.health[day] = this.health[day] || {});
    for (const [k, v] of Object.entries(stats)) if (typeof v === 'number' && !k.endsWith('Max')) h[k] = (h[k] || 0) + v;
  }

  onTrade() {}

  onPrices() {}
}

/** The same store, kept in plain files in one folder. For runs on a laptop; never used in production. */
class FileStore extends MemoryStore {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    const read = (name, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch { return fallback; } };
    this.state = read('state.json', {});
    this.health = read('health.json', {});
    for (const row of read('markets.json', [])) this.markets.set(row.cid, row);
    try {
      for (const line of fs.readFileSync(path.join(dir, 'trades.jsonl'), 'utf8').split('\n')) {
        if (!line) continue;
        const { id, ...doc } = JSON.parse(line); this.trades.set(id, doc);
      }
    } catch { /* first run */ }
  }

  async saveState(name, value) { await super.saveState(name, value); fs.writeFileSync(path.join(this.dir, 'state.json'), JSON.stringify(this.state)); }

  async upsertMarkets(rows) { await super.upsertMarkets(rows); fs.writeFileSync(path.join(this.dir, 'markets.json'), JSON.stringify([...this.markets.values()])); }

  async bumpHealth(day, stats) { await super.bumpHealth(day, stats); fs.writeFileSync(path.join(this.dir, 'health.json'), JSON.stringify(this.health)); }

  onTrade(id, doc) { fs.appendFileSync(path.join(this.dir, 'trades.jsonl'), `${JSON.stringify({ id, ...doc })}\n`); }

  onPrices(id, doc) { fs.appendFileSync(path.join(this.dir, 'prices.jsonl'), `${JSON.stringify({ id, ...doc })}\n`); }
}

module.exports = { MemoryStore, FileStore };
