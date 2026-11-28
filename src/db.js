// All database access. EVERY query is scoped by user_id, so one user can never
// read or change another user's data. Money is integer Toman.

const now = () => Math.floor(Date.now() / 1000);
const STATE_TTL = 60 * 60; // unfinished conversations expire after 1 hour

export const DEFAULT_CATEGORIES = {
  expense: [
    '🍽 خوراک و مواد غذایی', '🚌 حمل‌ونقل', '🛍 خرید', '🏠 مسکن و قبوض',
    '💊 سلامت و درمان', '🎓 آموزش', '🎬 تفریح', '💇 مراقبت شخصی',
    '🐾 حیوانات خانگی', '🎁 هدیه', '🚨 اضطراری / پیش‌بینی‌نشده', '📦 سایر',
  ],
  income: ['💼 حقوق', '💻 پروژه / فریلنس', '🎁 هدیه', '↩️ بازگشت پول', '📦 سایر'],
};

/** SQL expression for a user's balance; p = the parameter number holding user_id. */
const bal = (p) =>
  `(COALESCE((SELECT amount FROM opening_balances WHERE user_id=?${p}),0)` +
  ` + COALESCE((SELECT SUM(CASE type WHEN 'income' THEN amount ELSE -amount END)` +
  ` FROM transactions WHERE user_id=?${p} AND deleted_at IS NULL),0))`;

/* ---------------- webhook de-duplication ---------------- */

export async function claimUpdate(env, updateId) {
  const r = await env.DB
    .prepare('INSERT OR IGNORE INTO processed_updates (update_id, received_at) VALUES (?1, ?2)')
    .bind(updateId, now()).run();
  return r.meta.changes === 1;
}

/* ---------------- users & settings ---------------- */

async function seedCategories(env, userId) {
  const stmts = [];
  for (const type of ['expense', 'income']) {
    DEFAULT_CATEGORIES[type].forEach((name, i) => {
      stmts.push(env.DB.prepare(
        'INSERT OR IGNORE INTO categories (user_id, type, name, sort_order) VALUES (?1, ?2, ?3, ?4)',
      ).bind(userId, type, name, i));
    });
  }
  await env.DB.batch(stmts);
}

export async function upsertUser(env, from, chatId) {
  const user = await env.DB.prepare(
    `INSERT INTO users (telegram_id, chat_id, first_name, username, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(telegram_id) DO UPDATE SET
       chat_id = excluded.chat_id, first_name = excluded.first_name, username = excluded.username
     RETURNING *`,
  ).bind(from.id, chatId, from.first_name ?? null, from.username ?? null, now()).first();
  await env.DB.prepare('INSERT OR IGNORE INTO user_settings (user_id) VALUES (?1)').bind(user.id).run();
  if (!user.onboarded) await seedCategories(env, user.id); // idempotent
  return user;
}

export function getSettings(env, userId) {
  return env.DB.prepare('SELECT * FROM user_settings WHERE user_id = ?1').bind(userId).first();
}

const SETTING_COLS = ['timezone', 'allow_negative_balance', 'daily_report_enabled', 'daily_report_time', 'last_report_date'];

export async function updateSettings(env, userId, patch) {
  const keys = Object.keys(patch).filter((k) => SETTING_COLS.includes(k));
  if (!keys.length) return;
  const sql = `UPDATE user_settings SET ${keys.map((k, i) => `${k} = ?${i + 2}`).join(', ')} WHERE user_id = ?1`;
  await env.DB.prepare(sql).bind(userId, ...keys.map((k) => patch[k])).run();
}

/* ---------------- opening balance ---------------- */

const upsertOpening = (env, userId, amount) =>
  env.DB.prepare(
    `INSERT INTO opening_balances (user_id, amount, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(user_id) DO UPDATE SET amount = excluded.amount, updated_at = excluded.updated_at`,
  ).bind(userId, amount, now());

export async function setOpeningBalance(env, userId, amount) {
  await upsertOpening(env, userId, amount).run();
}

export async function completeOnboarding(env, userId, amount) {
  await env.DB.batch([
    upsertOpening(env, userId, amount),
    env.DB.prepare('UPDATE users SET onboarded = 1 WHERE id = ?1').bind(userId),
    env.DB.prepare('DELETE FROM conversation_state WHERE user_id = ?1').bind(userId),
  ]);
}

/* ---------------- conversation state ---------------- */

export async function getState(env, userId) {
  const row = await env.DB
    .prepare('SELECT state, data, updated_at FROM conversation_state WHERE user_id = ?1')
    .bind(userId).first();
  if (!row) return null;
  if (now() - row.updated_at > STATE_TTL) { await clearState(env, userId); return null; }
  let data = {};
  try { data = JSON.parse(row.data); } catch { /* ignore */ }
  return { state: row.state, data };
}

export async function setState(env, userId, state, data = {}) {
  await env.DB.prepare(
    `INSERT INTO conversation_state (user_id, state, data, updated_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(user_id) DO UPDATE SET state = excluded.state, data = excluded.data, updated_at = excluded.updated_at`,
  ).bind(userId, state, JSON.stringify(data), now()).run();
}

export async function clearState(env, userId) {
  await env.DB.prepare('DELETE FROM conversation_state WHERE user_id = ?1').bind(userId).run();
}

/* ---------------- balance ---------------- */

export async function getBalance(env, userId) {
  const r = await env.DB.prepare(`SELECT ${bal(1)} AS balance`).bind(userId).first();
  return r.balance;
}

/* ---------------- transactions ---------------- */

/**
 * Atomically saves a transaction. The insert itself enforces:
 *  - expenses can't make the balance negative (unless allowNegative),
 *  - the category belongs to this user and has the right type,
 *  - (if draftState) the draft still exists, so a double tap can't save twice.
 * Returns {ok:true,id} | {ok:false,reason:'duplicate'|'rejected'}.
 */
export async function saveTransaction(env, t) {
  const insert = env.DB.prepare(
    `INSERT INTO transactions
       (user_id, type, amount, description, category_id, tx_date, created_at, source_update_id)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
     WHERE (?2 = 'income' OR ?9 = 1 OR ${bal(1)} >= ?3)
       AND (?5 IS NULL OR EXISTS (SELECT 1 FROM categories WHERE id = ?5 AND user_id = ?1 AND type = ?2))
       AND (?10 IS NULL OR EXISTS (SELECT 1 FROM conversation_state WHERE user_id = ?1 AND state = ?10))`,
  ).bind(
    t.userId, t.type, t.amount, t.description ?? null, t.categoryId ?? null,
    t.txDate, now(), t.updateId, t.allowNegative ? 1 : 0, t.draftState ?? null,
  );
  const dropDraft = env.DB.prepare(
    `DELETE FROM conversation_state
     WHERE user_id = ?1 AND state = ?2
       AND EXISTS (SELECT 1 FROM transactions WHERE user_id = ?1 AND source_update_id = ?3)`,
  ).bind(t.userId, t.draftState ?? '', t.updateId);

  let results;
  try {
    results = await env.DB.batch([insert, dropDraft]);
  } catch (err) {
    if (/UNIQUE/i.test(String(err?.message))) return { ok: false, reason: 'duplicate' };
    throw err;
  }
  if (results[0].meta.changes !== 1) return { ok: false, reason: 'rejected' };
  return { ok: true, id: results[0].meta.last_row_id };
}

export function getTransaction(env, userId, id) {
  return env.DB.prepare(
    `SELECT t.*, c.name AS category_name
     FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.id = ?1 AND t.user_id = ?2`,
  ).bind(id, userId).first();
}

export function getLastTransaction(env, userId) {
  return env.DB.prepare(
    `SELECT id FROM transactions WHERE user_id = ?1 AND deleted_at IS NULL
     ORDER BY created_at DESC, id DESC LIMIT 1`,
  ).bind(userId).first();
}

export async function softDeleteTransaction(env, userId, id) {
  const r = await env.DB.prepare(
    'UPDATE transactions SET deleted_at = ?3 WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NULL',
  ).bind(id, userId, now()).run();
  return r.meta.changes === 1;
}

export async function restoreTransaction(env, userId, id, allowNegative) {
  const r = await env.DB.prepare(
    `UPDATE transactions SET deleted_at = NULL, updated_at = ?3
     WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NOT NULL
       AND (type = 'income' OR ?4 = 1 OR ${bal(2)} >= amount)`,
  ).bind(id, userId, now(), allowNegative ? 1 : 0).run();
  return r.meta.changes === 1;
}

export async function updateTransactionAmount(env, userId, id, amount, allowNegative) {
  const r = await env.DB.prepare(
    `UPDATE transactions SET amount = ?3, updated_at = ?4
     WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NULL
       AND (type = 'income' OR ?5 = 1 OR ?3 <= amount + ${bal(2)})`,
  ).bind(id, userId, amount, now(), allowNegative ? 1 : 0).run();
  return r.meta.changes === 1;
}

export async function updateTransactionDescription(env, userId, id, description) {
  const r = await env.DB.prepare(
    'UPDATE transactions SET description = ?3, updated_at = ?4 WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NULL',
  ).bind(id, userId, description, now()).run();
  return r.meta.changes === 1;
}

export async function updateTransactionCategory(env, userId, id, categoryId) {
  const r = await env.DB.prepare(
    `UPDATE transactions SET category_id = ?3, updated_at = ?4
     WHERE id = ?1 AND user_id = ?2 AND deleted_at IS NULL
       AND (?3 IS NULL OR EXISTS (
         SELECT 1 FROM categories WHERE id = ?3 AND user_id = ?2 AND type = transactions.type))`,
  ).bind(id, userId, categoryId, now()).run();
  return r.meta.changes === 1;
}

/** start/end are inclusive local dates (YYYY-MM-DD) or null. */
export async function listTransactions(env, userId, o = {}) {
  const { start = null, end = null, categoryId = null, limit = 50, offset = 0, asc = false } = o;
  const dir = asc ? 'ASC' : 'DESC';
  const r = await env.DB.prepare(
    `SELECT t.id, t.type, t.amount, t.description, t.tx_date, t.created_at, t.category_id,
            c.name AS category_name
     FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = ?1 AND t.deleted_at IS NULL
       AND (?2 IS NULL OR t.tx_date >= ?2) AND (?3 IS NULL OR t.tx_date <= ?3)
       AND (?4 IS NULL OR t.category_id = ?4)
     ORDER BY t.tx_date ${dir}, t.created_at ${dir}, t.id ${dir}
     LIMIT ?5 OFFSET ?6`,
  ).bind(userId, start, end, categoryId, limit, offset).all();
  return r.results;
}

export function getTotals(env, userId, start, end) {
  return env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN type = 'income'  THEN amount END), 0) AS income,
            COALESCE(SUM(CASE WHEN type = 'expense' THEN amount END), 0) AS expense,
            COUNT(*) AS count
     FROM transactions
     WHERE user_id = ?1 AND deleted_at IS NULL AND tx_date BETWEEN ?2 AND ?3`,
  ).bind(userId, start, end).first();
}

export async function getCategoryBreakdown(env, userId, start, end, type) {
  const r = await env.DB.prepare(
    `SELECT c.name AS name, SUM(t.amount) AS total, COUNT(*) AS n
     FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = ?1 AND t.type = ?4 AND t.deleted_at IS NULL AND t.tx_date BETWEEN ?2 AND ?3
     GROUP BY t.category_id ORDER BY total DESC`,
  ).bind(userId, start, end, type).all();
  return r.results;
}

export function getLastTransactionInfo(env, userId) {
  return env.DB.prepare(
    `SELECT tx_date, created_at FROM transactions WHERE user_id = ?1 AND deleted_at IS NULL
     ORDER BY created_at DESC, id DESC LIMIT 1`,
  ).bind(userId).first();
}

/* ---------------- categories ---------------- */

export async function listCategories(env, userId, type) {
  const r = await env.DB.prepare(
    `SELECT id, type, name FROM categories
     WHERE user_id = ?1 AND type = ?2 AND archived = 0 ORDER BY sort_order, id`,
  ).bind(userId, type).all();
  return r.results;
}

export async function listAllCategories(env, userId) {
  const r = await env.DB.prepare(
    `SELECT id, type, name FROM categories
     WHERE user_id = ?1 AND archived = 0 ORDER BY type DESC, sort_order, id`,
  ).bind(userId).all();
  return r.results;
}

export function getCategory(env, userId, id) {
  return env.DB.prepare('SELECT id, type, name, archived FROM categories WHERE id = ?1 AND user_id = ?2')
    .bind(id, userId).first();
}

export async function addCategory(env, userId, type, name) {
  const r = await env.DB.prepare(
    `INSERT INTO categories (user_id, type, name, sort_order)
     VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories WHERE user_id = ?1 AND type = ?2))
     ON CONFLICT(user_id, type, name) DO UPDATE SET archived = 0
     RETURNING id`,
  ).bind(userId, type, name).first();
  return r.id;
}

/** Returns true, or false if the name is already used. */
export async function renameCategory(env, userId, id, name) {
  try {
    const r = await env.DB.prepare('UPDATE categories SET name = ?3 WHERE id = ?1 AND user_id = ?2')
      .bind(id, userId, name).run();
    return r.meta.changes === 1;
  } catch (err) {
    if (/UNIQUE/i.test(String(err?.message))) return false;
    throw err;
  }
}

/** "Delete" = archive, so old transactions keep their category name. */
export async function archiveCategory(env, userId, id) {
  const r = await env.DB.prepare('UPDATE categories SET archived = 1 WHERE id = ?1 AND user_id = ?2')
    .bind(id, userId).run();
  return r.meta.changes === 1;
}

/* ---------------- daily reports (cron) ---------------- */

export async function listReportCandidates(env) {
  const r = await env.DB.prepare(
    `SELECT u.id AS user_id, u.chat_id, s.timezone, s.daily_report_time, s.last_report_date
     FROM user_settings s JOIN users u ON u.id = s.user_id
     WHERE s.daily_report_enabled = 1 AND u.onboarded = 1 LIMIT 500`,
  ).all();
  return r.results;
}

/** Marks today's report as sent; true only for the first caller (prevents double sends). */
export async function claimDailyReport(env, userId, date) {
  const r = await env.DB.prepare(
    `UPDATE user_settings SET last_report_date = ?2
     WHERE user_id = ?1 AND (last_report_date IS NULL OR last_report_date <> ?2)`,
  ).bind(userId, date).run();
  return r.meta.changes === 1;
}

export async function cleanup(env) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM processed_updates WHERE received_at < ?1').bind(t - 2 * 86400),
    env.DB.prepare('DELETE FROM conversation_state WHERE updated_at < ?1').bind(t - 86400),
  ]);
}
