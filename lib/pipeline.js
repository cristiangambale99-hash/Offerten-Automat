/* pipeline.js – Anfrage → Preis → Offerte → PDF → Mail */
const C = require('./core.js');
const D = require('./doc.js');
const db = require('./db.js');
const { htmlToPdf } = require('./pdf.js');
const { sendMail } = require('./mail.js');
const { offerToken } = require('./auth.js');
const M = require('./mails.js');
const TEAM = 'spezialreinigung@clean-service.ch';

function baseUrl() { return (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, ''); }
const now = () => M.stamp();

/* JetFormBuilder-Felder (Webhook) in den Mailtext-Standard übersetzen, den der Parser kennt */
function fieldsToMail(f) {
  const val = v => (v !== undefined && v !== null && String(v).trim() !== '') ? (Array.isArray(v) ? v.join(', ') : String(v)) : '';
  /* Felder wie putzfrau_aufmerksam[0], [1] … zu einem Feld zusammenführen */
  const nf = {}; for (const [k, v] of Object.entries(f)) { const b = k.replace(/\[\d*\]$/, ''); nf[b] = nf[b] !== undefined ? [].concat(nf[b], v) : v; } f = nf;
  const fk = Object.keys(f);
  /* exakter Feldname zuerst, sonst Feldname mit Präfix (z. B. umzug_termin_bis passt auf termin_bis) */
  const g = (...keys) => { for (const k of keys) { const v = val(f[k]); if (v) return v; } for (const k of keys) { const m = fk.find(x => x.toLowerCase().endsWith('_' + k.toLowerCase())); if (m && val(f[m])) return val(f[m]); } return ''; };
  const zusatz = fk.filter(k => /^(umzug_)?zusatz/i.test(k)).map(k => val(f[k])).filter(Boolean).join(', ');
  const bilder = g('bilder', 'umzug_bilder', 'Bilder', 'bilder_hinzufuegen');
  return `Offertanfrage für:\n${g('offertanfrage_fuer', 'anfrage_typ', 'typ_anfrage') || 'Umzugsreinigung'}\n\nAnrede: ${g('anrede', 'Anrede')}\nVorname: ${g('vorname', 'Vorname')}\nName: ${g('name', 'nachname', 'Name')}\n\nAdresse: ${g('adresse', 'Adresse', 'strasse')}\nPLZ: ${g('plz', 'PLZ')}\nOrt: ${g('ort', 'Ort')}\nTelefon: ${g('telefon', 'telefonnummer', 'Telefon', 'phone')}\nE-Mail: ${g('email', 'e_mail', 'E-Mail', 'mail')}\n\nObjekt:\nAnzahl Zimmer: ${g('anzahl_zimmer', 'umzug_anzahl_zimmer', 'zimmer')}\nQuadratmeter: ${g('quadratmeter', 'umzug_quadratmeter', 'umzug_quadratmeterliste', 'm2')} m2\nTyp: ${g('typ', 'umzug_typ', 'objekttyp')}\nVerschmutzungsgrad: ${g('verschmutzungsgrad', 'verschmutzung', 'umzug_verschmutzung')}\n\nZusatz:\n${zusatz}\nBalkon: ${g('balkon', 'umzug_balkon')}\nTerrasse: ${g('terrasse', 'umzug_terrasse')}\nSitzplatz: ${g('sitzplatz', 'umzug_sitzplatz')}\nGarage: ${g('garage', 'umzug_garage')}\n\nSpezielle Dienstleistungen:\nTeppich sprühextrahieren: ${g('teppich', 'teppich_spruehextrahieren', 'umzug_teppich')}\nVerglasung: ${g('verglasung', 'umzug_verglasung')}\nDübellöcher: ${g('duebelloecher', 'dubelloecher', 'umzug_duebelloecher', 'duebel')}\n\nGewünschter Reinigungstermin:\nVon: ${g('datum_von', 'termin_von', 'von')}\nBis: ${g('datum_bis', 'termin_bis', 'bis')}\n\nBilder:\n${bilder}\n\nNachricht:\n${g('nachricht', 'message', 'Nachricht')}\n\nWie sind Sie auf uns aufmerksam geworden?\n${g('quelle', 'aufmerksam', 'wie_aufmerksam', 'source')}\n\nDatenschutz:\n${g('datenschutz') ? 'Datenschutz akzeptiert' : ''}`;
}

/* Vollständiger Durchlauf. Gibt die gespeicherte Offerte zurück. */
async function processInquiry({ mailText, channel, raw, by }) {
  const [settings, prices] = await Promise.all([db.getSettings(), db.getPrices()]);
  const q = C.parseMail(mailText);
  const c = C.calc(q, prices);
  const flags = C.flags(q, c, settings, prices);
  const nr = await db.nextNr();
  const auto = settings.mode === 'auto' && flags.length === 0 && !!q.mail;
  const timeline = [[now(), channel === 'Telefon' ? `Telefonisch erfasst${by ? ' von ' + by : ''}` : `Anfrage über ${channel} eingegangen`], [now(), 'Preis berechnet, Offerte erstellt']];
  let o = await db.insertOffer({ nr, status: 'review', channel, received: new Date(), sentAt: null, q, c, flags, timeline, token: offerToken(nr), raw });
  // PDF immer erzeugen und ablegen
  try {
    const pdf = await renderOfferPdf(o, settings);
    const path = `${nr}/Auftragsofferte_${nr}.pdf`;
    await db.uploadPdf(path, pdf);
    o = await db.updateOffer(o.id, { pdfPath: path });
  } catch (e) { await db.logEvent('pdf_error', { nr, error: String(e.message || e) }); }
  if (auto) {
    o = await sendOffer(o, settings, 'Automat');
  } else {
    const t = o.timeline.concat([[now(), 'Angehalten: ' + (flags.map(f => f.t).join(', ') || (settings.mode !== 'auto' ? 'Freigabe gemäss Einstellung' : 'keine E-Mail-Adresse'))]]);
    o = await db.updateOffer(o.id, { timeline: t });
    const why = flags.length ? flags : [{ t: settings.mode !== 'auto' ? 'Freigabe gemäss Einstellung' : 'Keine E-Mail-Adresse des Kunden', d: '' }];
    try { await sendMail({ to: TEAM, cc: settings.cc, subject: `Freigabe nötig: Offerte ${nr} – ${q.vorname} ${q.name}, ${q.plz} ${q.ort}`, html: M.reviewTeamMail(o, why, baseUrl()) }); }
    catch (e) { await db.logEvent('mail_error', { nr, step: 'review_team', error: String(e.message || e) }); }
  }
  await db.logEvent('inquiry', { nr, channel, auto, flags: flags.map(f => f.t) });
  return o;
}

async function renderOfferPdf(o, settings) {
  const html = D.docHtml(o, settings, baseUrl());
  return htmlToPdf(html);
}

async function getOrRenderPdf(o, settings) {
  if (o.pdfPath) { const b = await db.downloadPdf(o.pdfPath); if (b) return b; }
  const pdf = await renderOfferPdf(o, settings);
  try { const path = `${o.nr}/Auftragsofferte_${o.nr}.pdf`; await db.uploadPdf(path, pdf); await db.updateOffer(o.id, { pdfPath: path }); } catch (_) { }
  return pdf;
}

async function sendOffer(o, settings, by) {
  settings = settings || await db.getSettings();
  const pdf = await getOrRenderPdf(o, settings);
  const q = o.q; const B = baseUrl();
  const html = D.mailHtml(o, settings, B).split('<table role="presentation" width="100%"').slice(1).join('<table role="presentation" width="100%"');
  const body = `<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:Verdana,Geneva,sans-serif;color:#3c3c3b"><table role="presentation" width="100%"${html}`;
  await sendMail({ to: q.mail, cc: settings.cc, subject: `Ihre Offerte ${o.nr} – Umzugsreinigung ${q.plz} ${q.ort}`, html: body, attachments: [{ filename: `Auftragsofferte ${o.nr}.pdf`, content: pdf }] });
  const t = o.timeline.concat([[now(), `${by === 'Automat' ? 'Automatisch' : 'Freigegeben von ' + by + ','} an ${q.mail} gesendet (Kopie ${settings.cc})`]]);
  return db.updateOffer(o.id, { status: 'sent', sentAt: new Date(), timeline: t });
}

async function recordOrder(o, form) {
  const settings = await db.getSettings(); const B = baseUrl();
  const auftrag = { verwaltung: form.verwaltung || '', uebergabe: form.uebergabe || '', termin: form.termin || '', neueAdresse: form.neue_adresse || '', ansprechperson: form.ansprechperson || '', telefon: form.telefon || '', schluessel: form.schluessel || '', parkplatz: form.parkplatz || '', zahlung: form.zahlung || 'Rechnung', ortDatum: form.ort_datum || '', signatur: form.signatur || null, agb: !!form.agb, ip: form.ip || '', at: new Date().toISOString() };
  const t = o.timeline.concat([[now(), 'Auftrag online erteilt (Kunde, unterschrieben)']]);
  const updated = await db.updateOffer(o.id, { status: 'accepted', auftrag, timeline: t });
  // Kopie an Kunde + Info an Team
  const sum = `<p>Verwaltung: ${esc(auftrag.verwaltung)}<br>Übergabetermin: ${esc(auftrag.uebergabe)}<br>Reinigungstermin: ${esc(auftrag.termin)}<br>Ansprechperson: ${esc(auftrag.ansprechperson)} · ${esc(auftrag.telefon)}<br>Schlüssel: ${esc(auftrag.schluessel)}<br>Parkplatz: ${esc(auftrag.parkplatz)}<br>Zahlungsart: ${esc(auftrag.zahlung)}<br>Neue Adresse: ${esc(auftrag.neueAdresse)}</p>`;
  try {
    await sendMail({ to: o.q.mail, cc: settings.cc, subject: `Eingang Ihrer Auftragserteilung ${o.nr} – Clean Service Scaramuzzo AG`, html: `<div style="font-family:Verdana,Geneva,sans-serif;font-size:10pt;color:#3c3c3b;line-height:1.6;max-width:640px"><img src="${B}/brand/logo.png" width="170" style="display:block;margin-bottom:18px"><p>${esc(anrede(o.q))}</p><p>Vielen Dank – Ihre Auftragserteilung für die Umzugsreinigung (Offerte ${o.nr}) ist bei uns eingegangen. Sie erhalten innert eines Arbeitstages unsere Auftragsbestätigung mit allen Details.</p>${sum}${auftrag.signatur ? `<p>Unterschrift:<br><img src="${auftrag.signatur}" width="220" style="border-bottom:1px solid #999"></p>` : ''}<p>Freundliche Grüsse<br><b>${esc(settings.name)}</b><br><span style="color:#767676">${esc(settings.fn)}</span></p><p style="color:#60beb3;font-weight:700;margin-top:18px">Clean Service Scaramuzzo AG</p><p style="color:#767676">Industriestrasse 5 · 8307 Effretikon · T 0844 355 355 · clean-service.ch</p></div>` });
  } catch (e) { await db.logEvent('mail_error', { nr: o.nr, step: 'order_copy', error: String(e.message || e) }); }
  try { await sendMail({ to: TEAM, cc: settings.cc, subject: `Auftrag online erteilt: Offerte ${o.nr} – ${o.q.vorname} ${o.q.name}, ${o.q.plz} ${o.q.ort}`, html: M.orderTeamMail(updated, auftrag, B) }); }
  catch (e) { await db.logEvent('mail_error', { nr: o.nr, step: 'order_team', error: String(e.message || e) }); }
  return updated;
}

/* Auftragsdaten, die beim Bestätigen festgelegt und später geändert werden können */
const ORDER_FIELDS = ['ausfuehrung', 'zeit', 'uebergabe', 'verwaltung', 'ansprechperson', 'telefon', 'schluessel', 'parkplatz', 'bemerkung'];
function cleanOrder(d) {
  const x = {}; for (const k of ORDER_FIELDS) x[k] = String((d || {})[k] ?? '').trim().slice(0, 400);
  x.ausfuehrung = M.toIso(x.ausfuehrung);
  if (x.zeit && !/^\d{1,2}:\d{2}$/.test(x.zeit)) x.zeit = '';
  return x;
}

async function confirmOrder(o, by, details) {
  const settings = await db.getSettings(); const B = baseUrl();
  const d = cleanOrder({ ...(o.auftrag || {}), ...(details || {}) });
  if (!d.ausfuehrung) throw Object.assign(new Error('Bitte ein Ausführungsdatum wählen'), { status: 400 });
  const auftrag = { ...(o.auftrag || {}), ...d, confirmedAt: new Date().toISOString(), confirmedBy: by, reminderSentAt: null };
  const draft = { ...o, auftrag };
  const pdf = await getOrRenderPdf(o, settings);
  await sendMail({ to: o.q.mail, cc: settings.cc, subject: `Auftragsbestätigung ${o.nr} – Umzugsreinigung ${M.shortDate(d.ausfuehrung)}`, html: M.confirmMail(draft, settings, B), attachments: [{ filename: `Auftragsofferte ${o.nr}.pdf`, content: pdf }] });
  const t = o.timeline.concat([[now(), `Auftrag bestätigt für ${M.shortDate(d.ausfuehrung)}${d.zeit ? ' ' + d.zeit : ''}, Bestätigung an ${o.q.mail} (${by})`]]);
  return db.updateOffer(o.id, { status: 'confirmed', auftrag, timeline: t });
}

async function changeOrder(o, by, details, grund, notify) {
  if (o.status !== 'confirmed') throw Object.assign(new Error('Nur bestätigte Aufträge können geändert werden'), { status: 400 });
  const settings = await db.getSettings(); const B = baseUrl();
  const prev = cleanOrder(o.auftrag || {}); const next = cleanOrder({ ...prev, ...(details || {}) });
  if (!next.ausfuehrung) throw Object.assign(new Error('Bitte ein Ausführungsdatum wählen'), { status: 400 });
  const changes = ORDER_FIELDS.filter(k => (prev[k] || '') !== (next[k] || '')).map(k => ({ k, from: prev[k] || '', to: next[k] || '' }));
  if (!changes.length) throw Object.assign(new Error('Es wurde nichts geändert'), { status: 400 });
  const auftrag = { ...(o.auftrag || {}), ...next, history: [...((o.auftrag || {}).history || []), { at: new Date().toISOString(), by, grund: grund || '', changes, notified: !!notify }] };
  if (changes.some(c => c.k === 'ausfuehrung' || c.k === 'zeit')) auftrag.reminderSentAt = null;
  const draft = { ...o, auftrag };
  if (notify) await sendMail({ to: o.q.mail, cc: settings.cc, subject: `Aktualisierte Auftragsbestätigung ${o.nr} – Umzugsreinigung ${M.shortDate(next.ausfuehrung)}`, html: M.changeMail(draft, settings, B, changes, grund) });
  const what = changes.map(c => `${M.FIELD_LBL[c.k]}: ${c.k === 'ausfuehrung' ? M.shortDate(c.from) + ' → ' + M.shortDate(c.to) : (c.from || '–') + ' → ' + (c.to || '–')}`).join('; ');
  const t = o.timeline.concat([[now(), `Auftrag geändert (${grund || 'ohne Grund'}): ${what}${notify ? ', Kunde informiert' : ', Kunde nicht informiert'} (${by})`]]);
  return db.updateOffer(o.id, { auftrag, timeline: t });
}

/* Offerte vor dem Versand anpassen: Angaben korrigieren, Zusatzpositionen ergänzen, Preis neu rechnen, PDF neu erzeugen */
const Q_FIELDS = ['anrede', 'vorname', 'name', 'adresse', 'plz', 'ort', 'tel', 'mail', 'zimmer', 'm2', 'typ', 'soil', 'wm', 'keller', 'estrich', 'balkon', 'terrasse', 'sitzplatz', 'garageMode', 'verglasung', 'teppich', 'von', 'bis'];
async function editOffer(o, by, patch) {
  if (!['review', 'sent'].includes(o.status)) throw Object.assign(new Error('Diese Offerte kann nicht mehr angepasst werden'), { status: 400 });
  const [settings, prices] = await Promise.all([db.getSettings(), db.getPrices()]);
  const q = { ...o.q };
  for (const k of Q_FIELDS) if (patch.q && k in patch.q) q[k] = patch.q[k];
  q.m2 = parseFloat(String(q.m2).replace(',', '.')) || 0; q.teppich = parseInt(q.teppich, 10) || 0;
  ['wm', 'keller', 'estrich'].forEach(k => q[k] = !!q[k]);
  q.garage = q.garageMode === 'besenrein' || q.garageMode === 'hochdruck';
  q.kanton = C.plzKanton(q.plz);
  q.extra = (patch.extra || []).map(x => ({ label: String(x.label || '').trim().slice(0, 120), amount: Math.round((parseFloat(x.amount) || 0) * 100) / 100 })).filter(x => x.label && x.amount);
  const c = withExtras(C.calc(q, prices), q.extra, prices);
  const flags = C.flags(q, c, settings, prices);
  const t = o.timeline.concat([[now(), `Offerte angepasst (${by}): neu ${C.chf(c.brutto)}`]]);
  let u = await db.updateOffer(o.id, { q, c, flags, timeline: t });
  const pdf = await renderOfferPdf(u, settings); const path = `${o.nr}/Auftragsofferte_${o.nr}.pdf`;
  await db.uploadPdf(path, pdf); u = await db.updateOffer(o.id, { pdfPath: path });
  return u;
}
function withExtras(c, extra, P) {
  if (!extra || !extra.length) return c;
  /* Positionen ohne Preis (z. B. Teppich ohne hinterlegten Ansatz) durch die manuelle Position ersetzen */
  const lines = c.lines.filter(l => !(l.grp === 'zusatz' && !l.amount)).concat(extra.map(x => ({ label: x.label, amount: x.amount, grp: 'zusatz', manual: true })));
  const add = extra.reduce((s, x) => s + x.amount, 0);
  const netto = c.netto + add, mwst = netto * P.mwst;
  return { ...c, lines, netto, mwst, brutto: C.r5(netto + mwst) };
}

/* Erinnerung 2 Tage vor der Ausführung (täglich vom Cron aufgerufen) */
async function sendReminders() {
  const settings = await db.getSettings(); const B = baseUrl(); const today = M.todayIso();
  const list = (await db.listOffers()).filter(o => o.status === 'confirmed' && o.auftrag && o.auftrag.ausfuehrung && !o.auftrag.reminderSentAt && o.q.mail);
  const done = [];
  for (const o of list) {
    const days = M.daysBetween(today, o.auftrag.ausfuehrung);
    if (days < 1 || days > 2) continue;
    try {
      await sendMail({ to: o.q.mail, cc: settings.cc, subject: `Erinnerung: Ihre Umzugsreinigung am ${M.longDate(o.auftrag.ausfuehrung)}`, html: M.reminderMail(o, settings, B) });
      await db.updateOffer(o.id, { auftrag: { ...o.auftrag, reminderSentAt: new Date().toISOString() }, timeline: o.timeline.concat([[now(), `Erinnerung (Schlüssel) an ${o.q.mail} gesendet`]]) });
      done.push(o.nr);
    } catch (e) { await db.logEvent('mail_error', { nr: o.nr, step: 'reminder', error: String(e.message || e) }); }
  }
  await db.logEvent('reminders', { today, sent: done });
  return done;
}

async function notifyTeam(subject, html) { try { const s = await db.getSettings(); await sendMail({ to: s.cc || 'spezialreinigung@clean-service.ch', subject, html }); } catch (_) { } }

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const anrede = q => q.anrede === 'Frau' ? 'Sehr geehrte Frau ' + q.name : q.anrede === 'Herr' ? 'Sehr geehrter Herr ' + q.name : 'Sehr geehrte Damen und Herren';

module.exports = { processInquiry, sendOffer, recordOrder, confirmOrder, changeOrder, editOffer, sendReminders, withExtras, renderOfferPdf, getOrRenderPdf, fieldsToMail, notifyTeam, baseUrl, now };
