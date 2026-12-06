import { DatabaseSync } from 'node:sqlite';

export type Currency = 'USD' | 'LBP';
type Line = { sku: string; qty: number };
export const rate = 89_500; // Fixed, illustrative LBP per dollar
const catalog = [
  ['101', 'Sourdough', 'Bakery', 225], ['102', 'Whole milk', 'Dairy', 175],
  ['103', 'Greek yogurt', 'Dairy', 125], ['104', 'Olive oil', 'Pantry', 849],
  ['105', 'Ground coffee', 'Pantry', 495], ['106', 'Sparkling water', 'Drinks', 65],
  ['107', 'Orange juice', 'Drinks', 235], ['108', 'Brown eggs', 'Dairy', 310],
  ['109', 'Sea salt', 'Pantry', 95],
] as const;

export function businessDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

// Nonnegative amounts only. Round a complete invoice once, half up.
export function toLbp(cents: number, exchangeRate = rate) {
  if (!Number.isSafeInteger(cents) || cents < 0 ||
      !Number.isSafeInteger(exchangeRate) || exchangeRate <= 0 ||
      !Number.isSafeInteger(cents * exchangeRate + 50)) throw Error('Invalid amount');
  return Math.floor((cents * exchangeRate + 50) / 100);
}

export function openRegister(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS products(
      sku TEXT PRIMARY KEY, name TEXT, category TEXT, cents INTEGER CHECK(cents>0));
    CREATE TABLE IF NOT EXISTS batches(
      id INTEGER PRIMARY KEY, sku TEXT REFERENCES products, remaining INTEGER CHECK(remaining>=0),
      expiry TEXT);
    CREATE TABLE IF NOT EXISTS receipts(
      id INTEGER PRIMARY KEY, token TEXT UNIQUE, day TEXT, currency TEXT,
      cents INTEGER, lbp INTEGER, lines TEXT, request TEXT);
  `);

  function atomic<T>(work: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = work();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  atomic(() => {
    if (db.prepare('SELECT 1 FROM products').get()) return;
    const product = db.prepare('INSERT INTO products VALUES (?,?,?,?)');
    const batch = db.prepare('INSERT INTO batches(sku,remaining,expiry) VALUES (?,?,?)');
    for (const row of catalog) {
      product.run(...row);
      batch.run(row[0], 12, null);
      batch.run(row[0], 3, '2099-01-01');
    }
  });

  function snapshot() {
    const day = businessDate();
    const products = db.prepare(`SELECT p.*, COALESCE(SUM(b.remaining),0) AS stock
      FROM products p LEFT JOIN batches b ON b.sku=p.sku AND (expiry IS NULL OR expiry>=?)
      GROUP BY p.sku ORDER BY p.sku`).all(day);
    const receipts = db.prepare(`SELECT id,currency,cents,lbp,lines FROM receipts
      WHERE day=? ORDER BY id DESC LIMIT 20`).all(day);
    const totals = db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(cents),0) AS cents
      FROM receipts WHERE day=?`).get(day);
    return { day, products, receipts, totals, rate };
  }

  function sell(token: string, currency: Currency, lines: Line[]) {
    if (typeof token !== 'string' || !/^[a-zA-Z0-9-]{8,64}$/.test(token) ||
        !['USD','LBP'].includes(currency) || !Array.isArray(lines) ||
        !lines.length || lines.length > catalog.length) throw Error('Invalid sale');
    const seen = new Set();
    for (const line of lines) {
      if (!line || typeof line.sku !== 'string' || seen.has(line.sku) ||
          !Number.isInteger(line.qty) || line.qty < 1 || line.qty > 999) throw Error('Invalid line');
      seen.add(line.sku);
    }
    const request = JSON.stringify([currency, lines.map(l => [l.sku, l.qty])]);
    return atomic(() => {
      const existing = db.prepare('SELECT id,request FROM receipts WHERE token=?').get(token);
      if (existing) {
        if (existing.request !== request) throw Error('Receipt key already used');
        return Number(existing.id);
      }
      const day = businessDate();
      let cents = 0;
      const details = lines.map(({ sku, qty }) => {
        const product = db.prepare('SELECT name,cents FROM products WHERE sku=?').get(sku);
        if (!product) throw Error('Unknown product');
        // Sell the earliest expiring batch first. Undated stock comes last.
        const batches = db.prepare(`SELECT id,remaining FROM batches WHERE sku=? AND remaining>0
          AND (expiry IS NULL OR expiry>=?) ORDER BY expiry IS NULL, expiry, id`).all(sku, day);
        let needed = qty;
        for (const batch of batches) {
          const taken = Math.min(needed, Number(batch.remaining));
          db.prepare('UPDATE batches SET remaining=remaining-? WHERE id=?').run(taken,batch.id);
          needed -= taken;
          if (!needed) break;
        }
        if (needed) throw Error('Insufficient stock for ' + product.name);
        cents += Number(product.cents) * qty;
        return { sku, qty, ...product };
      });
      const result = db.prepare(`INSERT INTO receipts(token,day,currency,cents,lbp,lines,request)
        VALUES (?,?,?,?,?,?,?)`).run(token,day,currency,cents,toLbp(cents),JSON.stringify(details),request);
      return Number(result.lastInsertRowid);
    });
  }
  return { sell, snapshot, db };
}
