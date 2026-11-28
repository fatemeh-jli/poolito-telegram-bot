// Cron job (every 15 minutes): sends daily reports to users who enabled them.
import { listReportCandidates, claimDailyReport, updateSettings, cleanup } from './db.js';
import { localDate, localTime } from './dates.js';
import { buildDailyReport } from './reports.js';
import { sendLong } from './telegram.js';

const MAX_PER_RUN = 15; // stays well inside the free-plan limit per invocation

export async function runScheduled(env) {
  try {
    await cleanup(env);
    const candidates = await listReportCandidates(env);
    let sent = 0;
    for (const c of candidates) {
      if (sent >= MAX_PER_RUN) break; // the rest are picked up by the next run
      let today; let time;
      try { today = localDate(c.timezone); time = localTime(c.timezone); } catch { continue; }
      if (c.last_report_date === today) continue; // already sent today
      if (time < c.daily_report_time) continue; // not time yet
      if (!(await claimDailyReport(env, c.user_id, today))) continue; // someone else sent it
      sent++;
      try {
        const { text } = await buildDailyReport(env, c.user_id, c.timezone, today, {});
        const res = await sendLong(env, c.chat_id, `🌙 ${text}`);
        if (!res.ok && (res.error_code === 403 || res.error_code === 400)) {
          await updateSettings(env, c.user_id, { daily_report_enabled: 0 }); // user blocked the bot
        }
      } catch (err) {
        console.error('daily report failed:', err?.message);
      }
    }
  } catch (err) {
    console.error('scheduled run failed:', err?.message);
  }
}
