/* mails.js – Mail-Vorlagen: interne Team-Mails und Kunden-Mails (Bestätigung, Änderung, Erinnerung) */
const TZ = 'Europe/Zurich';
const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const chf = n => 'CHF ' + Number(n || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, "'");

/* ---------- Datum ---------- */
/* Heutiges Datum in Zürich als YYYY-MM-DD */
function todayIso(d = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); }
/* dd.mm.yyyy / dd.mm.yy / YYYY-MM-DD → YYYY-MM-DD (oder '') */
function toIso(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/.exec(s); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return '';
}
const isoDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
/* «Freitag, 27. November 2026» */
function longDate(iso) { if (!iso) return ''; const d = isoDate(iso); return `${TAGE[d.getUTCDay()]}, ${d.getUTCDate()}. ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }
function shortDate(iso) { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; }
function daysBetween(fromIso, toIsoStr) { return Math.round((isoDate(toIsoStr) - isoDate(fromIso)) / 864e5); }
/* Termintext für Kunden: «Freitag, 27. November 2026, ab 08:00 Uhr» */
function terminText(a) { if (!a || !a.ausfuehrung) return a && a.termin ? a.termin : 'nach Vereinbarung'; return longDate(a.ausfuehrung) + (a.zeit ? `, ab ${a.zeit} Uhr` : ''); }
/* Übergabe «2026-12-01, 10:00» → «Dienstag, 1. Dezember 2026, 10:00 Uhr» */
function uebergabeText(v) { const iso = toIso(v); if (!iso) return v || '–'; const t = (String(v).match(/(\d{1,2}:\d{2})/) || [])[1]; return longDate(iso) + (t ? `, ${t} Uhr` : ''); }
/* Zeitstempel für den Verlauf in Zürcher Zeit: «12.11. 14:05» */
function stamp(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('de-CH', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map(x => [x.type, x.value]));
  return `${p.day}.${p.month}. ${p.hour}:${p.minute}`;
}

/* ---------- Bausteine ---------- */
const anrede = q => q.anrede === 'Frau' ? 'Sehr geehrte Frau ' + q.name : q.anrede === 'Herr' ? 'Sehr geehrter Herr ' + q.name : 'Sehr geehrte Damen und Herren';
const adr = q => (q.adresse ? q.adresse + ', ' : '') + q.plz + ' ' + q.ort;
const P = (t, m = '0 0 14px') => `<p style="margin:${m}">${t}</p>`;
function box(eyebrow, rows) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#eef7f8;border-radius:10px;margin:0 0 18px"><tr><td style="padding:16px 20px">
  <div style="font-size:8pt;letter-spacing:.12em;text-transform:uppercase;color:#1b8384;font-weight:700;margin-bottom:8px">${esc(eyebrow)}</div>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="font-size:10pt;line-height:1.55">${rows.filter(r => r && r[1]).map(r => `<tr><td valign="top" style="color:#767676;padding:3px 14px 3px 0;width:150px;white-space:nowrap">${esc(r[0])}</td><td valign="top" style="padding:3px 0">${r[2] ? r[1] : esc(r[1])}</td></tr>`).join('')}</table>
  </td></tr></table>`;
}
function button(label, url) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 22px"><tr><td style="background:#1b8384;border-radius:8px"><a href="${esc(url)}" style="display:inline-block;padding:13px 26px;color:#fff;font-weight:700;font-size:10.5pt;text-decoration:none;font-family:Verdana,Geneva,sans-serif">${esc(label)}</a></td></tr></table>`;
}
function shell(inner, BASE, footer = true) {
  return `<!doctype html><html lang="de-CH"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f3f4f6;font-family:Verdana,Geneva,sans-serif;color:#3c3c3b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#fff;border-radius:12px;border:1px solid #dcebee">
<tr><td style="padding:28px 36px 6px"><img src="${BASE}/brand/logo.png" alt="Clean Service by Scaramuzzo" width="180" style="display:block;width:180px;height:auto"></td></tr>
<tr><td style="padding:14px 36px ${footer ? '6px' : '28px'};font-size:10pt;line-height:1.6">${inner}</td></tr>
${footer ? `<tr><td style="padding:0 36px 28px"><img src="${BASE}/brand/iso.png" alt="ISO 9001 · ISO 14001 · ISO 45001" width="230" style="display:block;width:230px;height:auto"></td></tr>` : ''}
</table></td></tr></table></body></html>`;
}
function signature(S) {
  return `${P('Freundliche Grüsse', '0 0 4px')}<p style="margin:0 0 22px"><b>${esc(S.name)}</b><br><span style="color:#767676;font-size:9pt">${esc(S.fn)}</span></p>
  <p style="margin:0;color:#60beb3;font-weight:700">Clean Service Scaramuzzo AG</p><p style="margin:0 0 10px;color:#767676;font-size:9.5pt;line-height:1.6">Industriestrasse 5<br>8307 Effretikon<br><br>T 0844 355 355<br><a href="https://www.clean-service.ch" style="color:#1b8384">clean-service.ch</a></p>`;
}

/* ---------- Team-Mails (an spezialreinigung@) ---------- */
function teamShell({ eyebrow, title, intro, rows, notes, btn, BASE }) {
  const inner = `<div style="font-size:8pt;letter-spacing:.12em;text-transform:uppercase;color:#1b8384;font-weight:700">${esc(eyebrow)}</div>
  <div style="font-size:15pt;font-weight:700;margin:4px 0 12px;color:#3c3c3b">${esc(title)}</div>
  ${P(intro)}
  ${notes && notes.length ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#fff6e5;border:1px solid #f2d9a6;border-radius:10px;margin:0 0 16px"><tr><td style="padding:12px 16px;font-size:9.5pt;line-height:1.55;color:#5f4100">${notes.map(n => `<div style="margin:2px 0"><b>${esc(n.t)}</b>${n.d ? ' – ' + esc(n.d) : ''}</div>`).join('')}</td></tr></table>` : ''}
  ${box('Übersicht', rows)}
  ${button(btn.label, btn.url)}
  <p style="margin:0;color:#9ca3af;font-size:8pt">Automatische Meldung aus dem Offerten-Automat. Wenn der Knopf nicht funktioniert: ${esc(btn.url)}</p>`;
  return shell(inner, BASE, false);
}
function reviewTeamMail(o, flags, BASE) {
  const q = o.q;
  return teamShell({
    BASE, eyebrow: `Freigabe nötig · Offerte ${o.nr}`, title: `${q.vorname} ${q.name}, ${q.plz} ${q.ort}`,
    intro: 'Diese Offerte wurde nicht automatisch gesendet. Bitte kurz prüfen, bei Bedarf anpassen und freigeben – der Kunde erhält sie danach sofort.',
    notes: flags,
    rows: [['Objekt', `${q.zimmer ? q.zimmer + ' Zimmer, ' : ''}${q.m2} m², ${q.typ}`], ['Adresse', adr(q)], ['Wunschtermin', q.von ? `${q.von} – ${q.bis}` : 'nach Vereinbarung'], ['Kunde', `${q.mail || 'keine E-Mail'} · ${q.tel || ''}`], ['Preis', `${chf(o.c.brutto)} inkl. MwSt`], q.nachricht ? ['Nachricht', q.nachricht] : null],
    btn: { label: 'Prüfen und freigeben', url: `${BASE}/?offer=${o.nr}` }
  });
}
function orderTeamMail(o, a, BASE) {
  const q = o.q;
  return teamShell({
    BASE, eyebrow: `Auftrag online erteilt · Offerte ${o.nr}`, title: `${q.vorname} ${q.name}, ${q.plz} ${q.ort}`,
    intro: 'Der Kunde hat den Auftrag online erteilt und unterschrieben. Legen Sie das Ausführungsdatum fest und bestätigen Sie den Auftrag – der Kunde erhält die Auftragsbestätigung sofort.',
    rows: [['Wunschtermin', a.termin || '–'], ['Übergabe', uebergabeText(a.uebergabe)], ['Verwaltung', a.verwaltung], ['Ansprechperson', `${a.ansprechperson || ''} · ${a.telefon || ''}`], ['Schlüssel', a.schluessel], ['Parkplatz', a.parkplatz], ['Zahlung', a.zahlung], ['Betrag', `${chf(o.c.brutto)} inkl. MwSt`]],
    btn: { label: 'Auftrag prüfen und bestätigen', url: `${BASE}/?offer=${o.nr}&do=confirm` }
  });
}

/* ---------- Kunden-Mails ---------- */
function schluesselSatz(a) {
  const s = String(a.schluessel || '').toLowerCase();
  if (s.includes('milch')) return `Bitte hinterlegen Sie den Schlüssel bis ${a.zeit ? a.zeit + ' Uhr' : 'Arbeitsbeginn'} im Milchkasten. Nach der Reinigung legen wir ihn wieder dorthin zurück.`;
  if (s.includes('persön')) return `Bitte übergeben Sie uns den Schlüssel persönlich vor Ort${a.zeit ? ' um ' + a.zeit + ' Uhr' : ''}.`;
  if (s.includes('verwaltung')) return 'Bitte stellen Sie sicher, dass die Verwaltung uns den Schlüssel am Reinigungstag aushändigen kann.';
  return a.schluessel ? `Schlüssel: ${a.schluessel}.` : '';
}
function auftragRows(o, a) {
  return [['Objekt', adr(o.q)], ['Reinigung', terminText(a)], ['Abgabe', a.uebergabe ? `${uebergabeText(a.uebergabe)}${a.verwaltung ? ' · ' + a.verwaltung : ''}` : ''], ['Schlüssel', a.schluessel], ['Ansprechperson', a.ansprechperson ? `${a.ansprechperson}${a.telefon ? ' · ' + a.telefon : ''}` : ''], ['Betrag', `${chf(o.c.brutto)} inkl. MwSt`]];
}
function confirmMail(o, S, BASE) {
  const a = o.auftrag || {};
  const inner = P(esc(anrede(o.q))) + P('Wir danken Ihnen für den uns erteilten Auftrag und bestätigen Ihnen die Umzugsreinigung gemäss beiliegender Offerte.')
    + box(`Auftrag ${o.nr}`, auftragRows(o, a))
    + (a.bemerkung ? P(`<b>Hinweis:</b> ${esc(a.bemerkung)}`) : '')
    + P(`${esc(schluesselSatz(a))} Bitte stellen Sie sicher, dass die Wohnung am Reinigungstag geräumt ist und Wasser sowie Strom zur Verfügung stehen. Zwei Tage vor dem Termin erhalten Sie von uns eine kurze Erinnerung.`)
    + P('Bei Fragen erreichen Sie uns unter 0844 355 355 oder spezialreinigung@clean-service.ch.', '0 0 18px') + signature(S);
  return shell(inner, BASE);
}
const FIELD_LBL = { ausfuehrung: 'Reinigung', zeit: 'Arbeitsbeginn', uebergabe: 'Abgabe', verwaltung: 'Verwaltung', ansprechperson: 'Ansprechperson', telefon: 'Telefon', schluessel: 'Schlüssel', parkplatz: 'Parkplatz', bemerkung: 'Hinweis' };
function fieldText(k, v) { if (!v) return '–'; if (k === 'ausfuehrung') return longDate(v); if (k === 'zeit') return v + ' Uhr'; if (k === 'uebergabe') return uebergabeText(v); return v; }
function changeMail(o, S, BASE, changes, grund) {
  const a = o.auftrag || {};
  const rows = changes.map(c => [FIELD_LBL[c.k] || c.k, `<span style="color:#9a9a9a;text-decoration:line-through">${esc(fieldText(c.k, c.from))}</span><br><b>${esc(fieldText(c.k, c.to))}</b>`, true]);
  const inner = P(esc(anrede(o.q)))
    + P(`${/kunde/i.test(grund || '') ? 'Wie mit Ihnen besprochen, haben wir' : 'Wir haben'} die Angaben zu Ihrer Umzugsreinigung angepasst. Alle übrigen Angaben bleiben unverändert.`)
    + box('Was sich geändert hat', rows)
    + box(`Ihr Auftrag ${o.nr} – aktueller Stand`, auftragRows(o, a))
    + P('Bei Fragen erreichen Sie uns unter 0844 355 355 oder spezialreinigung@clean-service.ch.', '0 0 18px') + signature(S);
  return shell(inner, BASE);
}
function reminderMail(o, S, BASE) {
  const a = o.auftrag || {};
  const inner = P(esc(anrede(o.q)))
    + P(`In zwei Tagen ist es so weit: Am <b>${esc(terminText(a))}</b> reinigen wir Ihre Wohnung an der ${esc(adr(o.q))}.`)
    + box('Bitte denken Sie daran', [['Schlüssel', schluesselSatz(a)], ['Wohnung', 'Geräumt, Wasser und Strom eingeschaltet'], a.parkplatz ? ['Parkplatz', a.parkplatz] : null, a.uebergabe ? ['Abgabe', `${uebergabeText(a.uebergabe)}${a.verwaltung ? ' · ' + a.verwaltung : ''}`] : null])
    + P('Falls sich etwas geändert hat, melden Sie sich bitte kurz unter 0844 355 355 oder spezialreinigung@clean-service.ch.', '0 0 18px') + signature(S);
  return shell(inner, BASE);
}

module.exports = { esc, chf, todayIso, toIso, longDate, shortDate, daysBetween, terminText, uebergabeText, stamp, reviewTeamMail, orderTeamMail, confirmMail, changeMail, reminderMail, FIELD_LBL };
