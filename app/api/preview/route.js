import { requireUser, html, fail } from '../../../lib/http.js';
import * as db from '../../../lib/db.js';
import * as D from '../../../lib/doc.js';
import * as M from '../../../lib/mails.js';
export const dynamic = 'force-dynamic';
export async function GET(req) {
  try { requireUser(req); const u = new URL(req.url); const o = u.searchParams.get('id') ? await db.getOffer(u.searchParams.get('id')) : null; if (!o && u.searchParams.get('draft') !== '1') return html('not found', 404);
    const s = await db.getSettings(); const B = process.env.PUBLIC_BASE_URL || ''; const kind = u.searchParams.get('kind');
    if (u.searchParams.get('draft') === '1') { const C = require('../../../lib/core.js'); const prices = await db.getPrices(); const q = C.parseMail(u.searchParams.get('mail') || ''); const { data: ctr } = await db.sb().from('counters').select('value').eq('id', 'offer_nr').maybeSingle(); const draft = { nr: (ctr?.value || 0) + 1, q, c: C.calc(q, prices), received: new Date(), token: 'vorschau', flags: [] }; return html(D.docHtml(draft, s, B)); }
    if (kind === 'mail') return html(D.mailHtml(o, s, B));
    if (kind === 'auftrag') return html(D.auftragHtml(o, s, B).replace('%%PREVIEW%%', '1'));
    if (kind === 'bestaetigung' || kind === 'erinnerung') {
      let d = {}; try { d = JSON.parse(u.searchParams.get('details') || '{}'); } catch (_) { }
      const a = { ...(o.auftrag || {}), ...d }; a.ausfuehrung = M.toIso(a.ausfuehrung) || M.toIso(a.termin);
      if (d.uebergabe === undefined && a.uebergabe === '–') a.uebergabe = '';
      const draft = { ...o, auftrag: a };
      return html(kind === 'erinnerung' ? M.reminderMail(draft, s, B) : M.confirmMail(draft, s, B));
    }
    return html(D.docHtml(o, s, B));
  } catch (e) { return fail(e); }
}
