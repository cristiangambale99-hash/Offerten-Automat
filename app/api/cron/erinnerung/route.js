import { json, fail } from '../../../../lib/http.js';
import { sendReminders } from '../../../../lib/pipeline.js';
export const dynamic = 'force-dynamic'; export const maxDuration = 60;
/* Täglich vom Vercel-Cron aufgerufen: Schlüssel-Erinnerung 2 Tage vor der Ausführung */
export async function GET(req) {
  try {
    const ok = process.env.CRON_SECRET && req.headers.get('authorization') === `Bearer ${process.env.CRON_SECRET}`;
    if (!ok) return json({ error: 'forbidden' }, 403);
    const sent = await sendReminders();
    return json({ ok: true, sent });
  } catch (e) { return fail(e); }
}
