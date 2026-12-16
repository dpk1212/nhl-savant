'use strict';

const { COLLECTIONS } = require('../config');

const ALREADY_EXISTS = 6;

/**
 * Firestore store. Five collections, all prefixed fin_ so they sit apart from the sports data:
 *   fin_markets/{market id}   one market: asset, kind, strike, end time, result
 *   fin_trades/{trade id}     one trade, written once and never changed
 *   fin_prices/{yyyymmddHHMM} one price snapshot a minute for every undecided market
 *   fin_health/{yyyy-mm-dd}   running counts for the day
 *   fin_state/{name}          what the collector needs to pick up where it left off
 * Large maps are saved as one JSON string so Firestore does not index every key inside them.
 */
class FirestoreStore {
  constructor({ db, FieldValue }) {
    this.db = db; this.FieldValue = FieldValue;
  }

  col(name) { return this.db.collection(COLLECTIONS[name]); }

  async loadState(name) {
    const snap = await this.col('state').doc(name).get();
    if (!snap.exists) return null;
    try { return JSON.parse(snap.data().json); } catch { return null; }
  }

  async saveState(name, value) {
    await this.col('state').doc(name).set({ at: value.at || Date.now(), json: JSON.stringify(value) });
  }

  async upsertMarkets(rows) {
    for (let i = 0; i < rows.length; i += 400) {
      const batch = this.db.batch();
      for (const row of rows.slice(i, i + 400)) batch.set(this.col('markets').doc(row.cid), row, { merge: true });
      await batch.commit();
    }
  }

  /**
   * Saves trades not already saved. `create` refuses to overwrite, so reading the same trade
   * twice, or two jobs seeing it at once, can never change what was first recorded.
   * Returns how many were new. Throws when any trade could not be saved, so the caller retries.
   */
  async addTrades(rows) {
    const writer = this.db.bulkWriter();
    writer.onWriteError((err) => err.code !== ALREADY_EXISTS && err.failedAttempts < 3);
    let created = 0; let failed = 0;
    for (const { id, ...doc } of rows) {
      writer.create(this.col('trades').doc(id), doc).then(() => { created++; }, (err) => { if (err.code !== ALREADY_EXISTS) failed++; });
    }
    await writer.close();
    if (failed) throw new Error(`${failed} of ${rows.length} trades could not be saved`);
    return created;
  }

  async putPrices(id, doc) {
    const { markets, ...rest } = doc;
    await this.col('prices').doc(id).set({ ...rest, markets: JSON.stringify(markets) });
  }

  async bumpHealth(day, stats) {
    const inc = {};
    for (const [k, v] of Object.entries(stats)) if (typeof v === 'number' && !k.endsWith('Max')) inc[k] = this.FieldValue.increment(v);
    await this.col('health').doc(day).set({ day, at: Date.now(), ...inc }, { merge: true });
  }
}

module.exports = { FirestoreStore };
