// Gym-Widget für Scriptable (iPhone). Grössen: klein, mittel, gross und Sperrbildschirm.
// Liest nur aus den privaten GitHub-Repos gym-daten und garmin. Der Schlüssel liegt im iOS-Schlüsselbund.
// Einrichten: Skript einmal in Scriptable starten und den Schlüssel eingeben.

const KEY = "gym-widget-schluessel", OWN = "gym-widget-konto", SITE = "gym-app";
const fm = FileManager.local(), CACHE = fm.joinPath(fm.documentsDirectory(), "gym-widget.json");
const C = { ink: new Color("#f6f2ea"), mute: new Color("#f6f2ea", 0.72), dim: new Color("#f6f2ea", 0.2), co: new Color("#f28a5e"), Push: new Color("#f07f52"), Pull: new Color("#6fc3dc"), Legs: new Color("#f2cc5c") };
const SPLITS = ["Push", "Pull", "Legs"], WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"], MIN = 3;

// ---------- Datum ----------
const pad = n => String(n).padStart(2, "0"), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dt = s => new Date(s + "T12:00:00"), add = (s, n) => { const d = dt(s); d.setDate(d.getDate() + n); return iso(d) };
const monday = s => add(s, -((dt(s).getDay() + 6) % 7)), T = iso(new Date());
const kurz = s => s === T ? "heute" : s === add(T, 1) ? "morgen" : `${WD[dt(s).getDay()]} ${pad(dt(s).getDate())}.${pad(dt(s).getMonth() + 1)}.`;
const zahl = (v, d = 0) => v == null ? "–" : v.toLocaleString("de-CH", { minimumFractionDigits: d, maximumFractionDigits: d });
const schlaf = m => m ? `${Math.floor(m / 60)} h ${pad(Math.round(m % 60))}` : "–";

// ---------- GitHub ----------
async function api(path, raw) {
  const r = new Request(`https://api.github.com/repos/${Keychain.get(OWN)}/${path}`);
  r.headers = { Authorization: "Bearer " + Keychain.get(KEY), Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  r.timeoutInterval = 15;
  const j = await r.loadJSON(), s = r.response.statusCode;
  if (s !== 200) throw new Error(s === 401 ? "Schlüssel ungültig" : s === 404 || s === 403 ? "Kein Zugriff auf " + path.split("/")[0] : "GitHub: Fehler " + s);
  return j;
}
async function laden() {
  const list = await api("gym-daten/contents/daten"), docs = {};
  for (const f of list.filter(f => f.name.endsWith(".json"))) Object.assign(docs, await api("gym-daten/contents/daten/" + f.name, true));
  const g = await api("garmin/contents/data/app.json", true).catch(() => ({ tage: {} }));
  return auswerten(docs, g.tage || {});
}

// ---------- Auswertung: gleiche Regeln wie in der App ----------
function auswerten(docs, tage) {
  const val = p => docs[p] && !docs[p].x ? docs[p].v : null, alle = c => Object.keys(docs).filter(k => k.startsWith(c + "/") && !docs[k].x).map(k => docs[k].v);
  const S = alle("sessions").sort((a, b) => b.datum.localeCompare(a.datum) || (b.createdAt || 0) - (a.createdAt || 0));
  const abs = ((val("config/absences") || {}).items || []).filter(a => a.von && a.bis), prefs = (val("config/settings") || {}).prefs || {};
  const weg = d => abs.find(a => d >= a.von && d <= a.bis), fix = prefs.fixDays || [1, 3, 0], ziel = prefs.weekGoal || 4;
  const folge = s => SPLITS[(SPLITS.indexOf(s) + 1) % 3], next = S.length ? folge(S[0].split) : "Push";
  const cnt = {}; SPLITS.forEach(x => cnt[x] = S.filter(s => s.split === x).length);
  const plan = []; let sp = next;
  for (let i = S.some(s => s.datum === T) ? 1 : 0; i < 60 && plan.length < 3; i++) { const d = add(T, i); if (fix.includes(dt(d).getDay()) && !weg(d)) { cnt[sp]++; plan.push({ d, n: `${sp} ${pad(cnt[sp])}`, sp }); sp = folge(sp) } }
  const wo = {}; S.forEach(s => { const m = monday(s.datum); wo[m] = (wo[m] || 0) + 1 });
  const cur = monday(T), frei = m => [0, 1, 2, 3, 4, 5, 6].filter(i => weg(add(m, i))).length >= 3, first = Object.keys(wo).sort()[0] || cur;
  let serie = 0; for (let m = (wo[cur] || 0) >= MIN ? cur : add(cur, -7); m >= first; m = add(m, -7)) { if ((wo[m] || 0) >= MIN) serie++; else if (!frei(m)) break }
  const gt = Object.keys(tage).sort(), letzt = k => { const d = gt.slice().reverse().find(d => tage[d][k] != null); return d ? { d, v: tage[d][k] } : null };
  const kg = {}; gt.forEach(d => { if (tage[d].gewicht) kg[d] = tage[d].gewicht }); alle("body").forEach(b => { if (b.kg) kg[b.datum] = +b.kg });
  const kd = Object.keys(kg).sort().pop(), g = tage[T] || null, kal = {};
  S.forEach(s => { if (s.datum >= add(cur, -21)) kal[s.datum] = s.split });
  return { stand: Date.now(), next, plan, serie, now: wo[cur] || 0, ziel, kal, heute: S.filter(s => s.datum === T).map(s => s.einheit).join(" + "), weg: weg(T) ? { g: weg(T).grund, b: weg(T).bis } : null, tag: T,
    g: g && { r: g.readiness, s: g.schlafMin, sc: g.schlafScore, h: g.hrv, p: g.ruhepuls, b: g.bb }, kg: kd ? { d: kd, v: kg[kd] } : null, kfa: letzt("kfa") };
}

// ---------- Zeichnen ----------
function ring(v, size, big, small) {
  const k = 3, c = new DrawContext(); c.size = new Size(size * k, size * k); c.opaque = false; c.respectScreenScale = false;
  const w = size * k * 0.085, R = size * k / 2 - w / 2 - 1, m = size * k / 2;
  const bogen = (bis, col) => { c.setFillColor(col); const n = Math.max(1, Math.round(bis * 220)); for (let i = 0; i <= n; i++) { const a = bis * i / n * 2 * Math.PI - Math.PI / 2; c.fillEllipse(new Rect(m + Math.cos(a) * R - w / 2, m + Math.sin(a) * R - w / 2, w, w)) } };
  bogen(1, new Color("#4d5c64")); if (v) bogen(Math.min(1, v / 100), C.ink);
  c.setTextAlignedCenter(); c.setTextColor(C.ink); c.setFont(Font.lightSystemFont(size * k * 0.34)); c.drawTextInRect(big, new Rect(0, m - size * k * 0.25, size * k, size * k * 0.42));
  c.setFont(Font.semiboldSystemFont(size * k * 0.1)); c.drawTextInRect(small, new Rect(0, m + size * k * 0.16, size * k, size * k * 0.16));
  return c.getImage();
}
const txt = (p, s, f, col = C.ink, n = 1) => { const t = p.addText(String(s)); t.font = f; t.textColor = col; t.lineLimit = n; t.minimumScaleFactor = 0.7; return t };
const F = { t: Font.semiboldSystemFont(13), k: Font.mediumSystemFont(12), v: Font.semiboldSystemFont(13), n: Font.semiboldSystemFont(22) };
const col = p => { const s = p.addStack(); s.layoutVertically(); return s };
function zeile(p, a, b) { const s = p.addStack(); s.centerAlignContent(); txt(s, a, F.k, C.mute); s.addSpacer(); txt(s, b, F.v); return s }
function punkt(p, c, z = 9) { const s = p.addStack(); s.size = new Size(z, z); s.cornerRadius = z / 2; s.backgroundColor = c }
function flamme(p, D, z = 15, k) { const s = p.addStack(); s.centerAlignContent(); s.spacing = 4; const i = s.addImage(SFSymbol.named("flame.fill").image); i.imageSize = new Size(z, z); i.tintColor = D.serie ? C.co : C.dim; txt(s, `${D.serie} ${k ? "Wo." : D.serie === 1 ? "Woche" : "Wochen"}`, F.v) }
function woche(p, D) { const s = p.addStack(); s.centerAlignContent(); s.spacing = 5; for (let i = 0; i < Math.max(D.ziel, D.now); i++) punkt(s, i < D.now ? C.ink : C.dim); s.addSpacer(3); txt(s, `${D.now}/${D.ziel}`, F.k, C.mute) }
function naechste(p, D) {
  const n = D.plan[0], k = p.addStack(); k.centerAlignContent(); k.spacing = 6; punkt(k, C[n ? n.sp : D.next]);
  txt(k, D.err ? D.err : D.weg ? `${D.weg.g} bis ${kurz(D.weg.b)}` : D.heute ? `${D.heute} erledigt` : "Nächstes Training", F.k, C.mute);
  txt(p, n ? n.n : D.next, F.n); if (n) txt(p, kurz(n.d), F.v, n.d === T ? C.co : C.ink);
}
function kalender(p, D) {
  const s = p.addStack(); const st = add(monday(T), -21);
  for (let w = 0; w < 4; w++) { const c = s.addStack(); c.spacing = 3; for (let i = 0; i < 7; i++) { const d = add(st, w * 7 + i), b = c.addStack(); b.size = new Size(7, 16); b.cornerRadius = 3; b.backgroundColor = D.kal[d] ? C[D.kal[d]] : d > T ? new Color("#f6f2ea", 0.07) : C.dim; if (d === T) { b.borderWidth = 1; b.borderColor = C.ink } } if (w < 3) s.addSpacer() }
}
function widget(D, fam, err) {
  const w = new ListWidget(); w.refreshAfterDate = new Date(Date.now() + 30 * 6e4);
  if (!D) { txt(w, err || "Skript in Scriptable öffnen und einrichten", F.t, fam.startsWith("acc") ? Color.white() : C.ink, 4); if (!fam.startsWith("acc")) w.backgroundColor = new Color("#1f2f39"); return w }
  D.err = err && err !== "offline" ? err : ""; const n = D.plan[0], g = D.g, r = g ? g.r : null;
  if (fam === "accessoryInline") { txt(w, `${n ? n.n : D.next} · Bereitschaft ${zahl(r)}`, F.k); return w }
  if (fam === "accessoryCircular") { w.addAccessoryWidgetBackground = true; const a = w.addText(zahl(r)); a.font = Font.semiboldSystemFont(24); a.centerAlignText(); a.minimumScaleFactor = 0.6; const b = w.addText("Bereit"); b.font = Font.mediumSystemFont(10); b.centerAlignText(); return w }
  if (fam === "accessoryRectangular") { txt(w, n ? `${n.n} · ${kurz(n.d)}` : D.next, Font.semiboldSystemFont(15), Color.white()); txt(w, `Bereitschaft ${zahl(r)} · Schlaf ${g ? schlaf(g.s) : "–"}`, F.k, Color.white()); txt(w, `Serie ${D.serie} Wo. · ${D.now}/${D.ziel} diese Woche`, F.k, Color.white()); return w }
  try { w.backgroundImage = fm.readImage(bild(fam)) } catch (e) { const l = new LinearGradient(); l.colors = [new Color("#4d626e"), new Color("#16252b")]; l.locations = [0, 1]; w.backgroundGradient = l }
  if (fam === "small") {
    w.setPadding(14, 14, 14, 14); const t = w.addStack(); t.topAlignContent(); t.addImage(ring(r, 62, zahl(r), "BEREIT")).imageSize = new Size(62, 62); t.addSpacer(); const f = col(t); flamme(f, D, 13, true); w.addSpacer(); naechste(w, D); return w;
  }
  w.setPadding(16, 16, 16, 16); const row = w.addStack(); row.centerAlignContent();
  row.addImage(ring(r, 104, zahl(r), "BEREIT")).imageSize = new Size(104, 104); row.addSpacer(16);
  const R = col(row); naechste(R, D); R.addSpacer(8); zeile(R, "Schlaf", g ? schlaf(g.s) : "–"); R.addSpacer(3); zeile(R, "HRV · Puls", g ? `${zahl(g.h)} · ${zahl(g.p)}` : "–"); R.addSpacer(3); const z = R.addStack(); z.centerAlignContent(); flamme(z, D, 13); z.addSpacer(); txt(z, `${D.now}/${D.ziel}`, F.k, C.mute);
  if (fam === "medium") return w;
  w.addSpacer(16); const kh = w.addStack(); kh.centerAlignContent(); txt(kh, "Letzte 4 Wochen", F.t); kh.addSpacer(); for (const x of SPLITS) { punkt(kh, C[x], 8); kh.addSpacer(4); txt(kh, x, F.k, C.mute); if (x !== "Legs") kh.addSpacer(9) } w.addSpacer(8); kalender(w, D);
  w.addSpacer(16); zeile(w, "Gewicht", D.kg ? `${zahl(D.kg.v, 1)} kg` : "–"); w.addSpacer(5); zeile(w, "Körperfett (geschätzt)", D.kfa ? `${zahl(D.kfa.v, 1)} %` : "–"); w.addSpacer(5); zeile(w, "Body Battery morgens", g ? zahl(g.b) : "–"); w.addSpacer(5); zeile(w, "Danach", D.plan.slice(1).map(p => `${p.n} ${kurz(p.d)}`).join(", "));
  w.addSpacer(); const s = new Date(D.stand); txt(w, `Stand ${pad(s.getDate())}.${pad(s.getMonth() + 1)}. ${pad(s.getHours())}:${pad(s.getMinutes())}${err ? " · " + err : ""}`, Font.mediumSystemFont(11), C.mute); return w;
}
const bild = f => fm.joinPath(fm.documentsDirectory(), `gym-widget-${f === "medium" ? "breit" : "quadrat"}.jpg`);
async function bilder() { for (const f of ["medium", "small"]) if (!fm.fileExists(bild(f))) try { fm.writeImage(bild(f), await new Request(`https://${Keychain.get(OWN)}.github.io/${SITE}/widget-${f === "medium" ? "breit" : "quadrat"}.jpg`).loadImage()) } catch (e) {} }

// ---------- Ablauf ----------
async function einrichten() {
  const a = new Alert(); a.title = "Gym-Widget"; a.message = "GitHub-Benutzername und ein Schlüssel, der gym-daten und garmin nur lesen darf."; a.addTextField("Benutzername", Keychain.contains(OWN) ? Keychain.get(OWN) : ""); a.addSecureTextField("github_pat_…"); a.addAction("Speichern"); a.addCancelAction("Abbrechen");
  if (await a.presentAlert() < 0) return false; const o = a.textFieldValue(0).trim(), k = a.textFieldValue(1).trim(); if (!o || !k) return false; Keychain.set(OWN, o); Keychain.set(KEY, k); return true;
}
async function start() {
  const da = () => Keychain.contains(KEY) && Keychain.contains(OWN); let D = null, err = "";
  if (config.runsInApp && !da() && !(await einrichten())) return;
  if (da()) { await bilder(); try { D = await laden(); fm.writeString(CACHE, JSON.stringify(D)) } catch (e) { err = /Schlüssel|Zugriff|GitHub/.test(e.message) ? e.message : "offline"; if (fm.fileExists(CACHE)) { D = JSON.parse(fm.readString(CACHE)); if (D.tag !== T) D.g = null; if (D.tag !== T) D.heute = "" } } }
  if (!config.runsInApp) { Script.setWidget(widget(D, config.widgetFamily || "medium", err)); return }
  const m = new Alert(); m.title = D && !err ? "Das Widget ist bereit" : "Hat nicht geklappt"; m.message = D && !err ? "Lege es jetzt auf den Home-Bildschirm. Hier siehst du eine Vorschau." : (err === "offline" ? "Keine Verbindung zu GitHub." : err);
  m.addAction("Vorschau klein"); m.addAction("Vorschau mittel"); m.addAction("Vorschau gross"); m.addAction("Schlüssel ändern"); m.addCancelAction("Fertig"); const i = await m.presentSheet();
  if (i === 0) await widget(D, "small", err).presentSmall(); if (i === 1) await widget(D, "medium", err).presentMedium(); if (i === 2) await widget(D, "large", err).presentLarge(); if (i === 3 && await einrichten()) return start();
}
await start();
Script.complete();
