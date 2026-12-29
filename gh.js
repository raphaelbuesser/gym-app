/* Speicher: alles liegt zuerst auf dem Gerät und wird mit dem privaten Repo gym-daten abgeglichen.
   Garmin-Werte kommen fertig umgerechnet aus dem privaten Repo garmin (data/app.json).
   Pro Eintrag gewinnt die neuere Fassung; gelöschte Einträge bleiben als Vermerk (x) stehen. */
(() => {
  const LS = localStorage, OWNER = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : (LS.getItem('gym.owner') || '');
  const DATEN = 'gym-daten', GARMIN = 'garmin', DIR = 'daten';
  const read = (k, d) => { try { return JSON.parse(LS.getItem(k)) ?? d } catch (e) { return d } };
  let token = LS.getItem('gym.key') || '', docs = read('gym.docs', {}), shas = read('gym.shas', {}), gar = read('gym.garmin', {}), subs = [], busy = false, again = false, timer = null;
  const GH = window.GH = { state: token ? 'wait' : 'none', last: +LS.getItem('gym.last') || 0, garminState: '', onstate() {}, get ready() { return !!token }, owner: OWNER };
  const clone = o => JSON.parse(JSON.stringify(o));
  const setState = s => { GH.state = s; GH.onstate() };
  const store = () => { try { LS.setItem('gym.docs', JSON.stringify(docs)) } catch (e) { throw { code: 'quota_exceeded' } } };
  const enc = s => { const b = new TextEncoder().encode(s); let r = ''; for (let i = 0; i < b.length; i += 8192) r += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(r) };
  const dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
  async function api(path, o = {}, key = token) {
    let r; try { r = await fetch('https://api.github.com/repos/' + OWNER + '/' + path, { cache: 'no-store', ...o, headers: { Authorization: 'Bearer ' + key, Accept: o.accept || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } }) } catch (e) { throw { code: 'offline' } }
    if (r.status === 401) throw { code: 'auth' };
    if (!r.ok) throw { code: 'http', status: r.status };
    return r;
  }
  const fileOf = p => { const [c, id] = p.split('/'); if (c === 'drafts') return null; const y = c === 'sessions' && /^\d{4}-/.test(id) ? id.slice(0, 4) : ''; return c === 'sessions' ? `trainings-${y || 'andere'}.json` : 'stand.json' };
  const fire = ps => subs.forEach(s => { if (ps.some(p => p === s.p || p.startsWith(s.p + '/'))) setTimeout(() => s.f(snap(s.p)), 0) });
  const val = p => docs[p] && !docs[p].x ? docs[p].v : undefined;
  function snap(p) {
    const doc = (id, v) => ({ id, exists: v !== undefined, data: () => clone(v) });
    if (p === 'garmin') return { docs: Object.entries(gar.tage || {}).map(([d, v]) => doc(d, v)), metadata: { fromCache: false } };
    if (p.includes('/')) return doc(p.split('/')[1], val(p));
    return { docs: Object.keys(docs).filter(k => k.startsWith(p + '/') && !docs[k].x).map(k => doc(k.slice(p.length + 1), docs[k].v)), metadata: { fromCache: false } };
  }
  const put = (p, e) => { docs[p] = { t: Math.max(Date.now(), (docs[p]?.t || 0) + 1), ...e }; if (fileOf(p)) docs[p].d = 1; store(); fire([p]); if (fileOf(p)) { setState(navigator.onLine === false ? 'offline' : 'wait'); clearTimeout(timer); timer = setTimeout(sync, 1200) } };
  const ref = p => ({
    onSnapshot(f) { subs.push({ p, f }); setTimeout(() => f(snap(p)), 0) },
    get: async () => snap(p),
    set: async v => put(p, { v: clone(v) }),
    delete: async () => { if (fileOf(p)) put(p, { x: 1 }); else { delete docs[p]; store() } }
  });
  async function pull(f) {
    let j; try { j = await (await api(`${DATEN}/contents/${DIR}/${f}`)).json() } catch (e) { if (e.status === 404) return { sha: null, docs: {} }; throw e }
    const txt = j.content ? dec(j.content) : await (await api(`${DATEN}/contents/${DIR}/${f}`, { accept: 'application/vnd.github.raw+json' })).text();
    return { sha: j.sha, docs: JSON.parse(txt) };
  }
  function merge(r) { const ch = []; for (const [p, e] of Object.entries(r)) if (!docs[p] || e.t > docs[p].t) { docs[p] = e; ch.push(p) } if (ch.length) { store(); fire(ch) } }
  async function sync() {
    if (!token) return; if (busy) { again = true; return } busy = true; clearTimeout(timer);
    try {
      let list = []; try { list = await (await api(`${DATEN}/contents/${DIR}`)).json() } catch (e) { if (e.status !== 404) throw e }
      for (const f of list) if (f.name.endsWith('.json') && shas[f.name] !== f.sha) { const r = await pull(f.name); merge(r.docs); shas[f.name] = r.sha }
      const dirty = new Set(Object.keys(docs).filter(p => docs[p].d).map(fileOf));
      for (const f of dirty) for (let n = 0; ; n++) {
        const mine = Object.keys(docs).filter(p => fileOf(p) === f).sort(), sent = {};
        const out = '{\n' + mine.map(p => { const { d, ...e } = docs[p]; sent[p] = e.t; return JSON.stringify(p) + ':' + JSON.stringify(e) }).join(',\n') + '\n}\n';
        try {
          const r = await (await api(`${DATEN}/contents/${DIR}/${f}`, { method: 'PUT', body: JSON.stringify({ message: 'Gym-App: ' + f, content: enc(out), ...(shas[f] ? { sha: shas[f] } : {}) }) })).json();
          shas[f] = r.content.sha; for (const p of mine) if (docs[p].t === sent[p]) delete docs[p].d; store(); break;
        } catch (e) { if ((e.status !== 409 && e.status !== 422) || n > 3) throw e; const r = await pull(f); merge(r.docs); shas[f] = r.sha }
      }
      LS.setItem('gym.shas', JSON.stringify(shas)); GH.last = Date.now(); LS.setItem('gym.last', GH.last); setState('ok');
    } catch (e) { LS.setItem('gym.shas', JSON.stringify(shas)); setState(e.code === 'auth' ? 'auth' : e.code === 'offline' ? 'offline' : 'error') }
    busy = false; if (again) { again = false; sync() }
  }
  async function garmin() { const j = await (await api(`${GARMIN}/contents/data/app.json`, { accept: 'application/vnd.github.raw+json' })).json(); gar = j; try { LS.setItem('gym.garmin', JSON.stringify(j)) } catch (e) {} fire(['garmin']) }
  const wait = ms => new Promise(r => setTimeout(r, ms)); let gBusy = false;
  const run = async () => (await (await api(`${GARMIN}/actions/workflows/fetch.yml/runs?per_page=1`)).json()).workflow_runs[0];
  GH.garmin = async (manual) => {
    if (!token || gBusy) return; gBusy = true; const say = s => { GH.garminState = s; GH.onstate() };
    try {
      await garmin().catch(e => { if (e.status !== 404) throw e });
      const age = Date.now() - Math.max(Date.parse(gar.abgerufen || 0) || 0, +LS.getItem('gym.gtry') || 0);
      if (age < (manual ? 5 : 180) * 6e4) { say(manual ? 'Gerade erst abgerufen. Bitte kurz warten.' : ''); gBusy = false; return }
      LS.setItem('gym.gtry', Date.now()); const old = (await run())?.id; say('Garmin wird abgerufen …');
      await api(`${GARMIN}/actions/workflows/fetch.yml/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
      let r; for (let i = 0; i < 24; i++) { await wait(GH.poll || 12000); r = await run(); if (r && r.id !== old && r.status === 'completed') break; r = null }
      if (!r) say('Abruf dauert länger. Die Werte kommen beim nächsten Öffnen.'); else if (r.conclusion !== 'success') say('Der Garmin-Abruf ist fehlgeschlagen.'); else { await garmin(); say('') }
    } catch (e) { say(e.code === 'offline' ? 'Offline, Garmin wird später abgerufen.' : e.code === 'auth' ? 'Der Schlüssel ist ungültig oder abgelaufen.' : e.status === 403 || e.status === 404 ? 'Dem Schlüssel fehlt der Zugriff auf das Repo garmin.' : 'Garmin ist gerade nicht erreichbar.') }
    gBusy = false;
  };
  GH.connect = async key => { key = key.trim(); const r = await (await api(DATEN, {}, key)).json(); if (!r.private) throw { code: 'public' }; await api(`${GARMIN}/actions/workflows/fetch.yml`, {}, key).catch(e => { throw e.status ? { code: 'garmin' } : e }); token = key; LS.setItem('gym.key', key); try { navigator.storage && navigator.storage.persist && navigator.storage.persist() } catch (e) {} setState('wait'); await sync(); if (GH.state !== 'ok') throw { code: GH.state } };
  GH.forget = () => { token = ''; LS.removeItem('gym.key'); setState('none') };
  GH.open = () => Object.values(docs).filter(e => e.d).length;
  GH.sync = sync;
  /* Fotos: im Repo unter bilder/, auf dem Gerät im Zwischenspeicher, ausgeliefert vom Service Worker */
  const bild = async id => { const c = await caches.open('bilder'), u = new URL('bild/' + id, location.href).href; if (!(await c.match(u))) { const r = await api(`${DATEN}/contents/bilder/${id}.jpg`, { accept: 'application/vnd.github.raw+json' }); await c.put(u, new Response(await r.blob(), { headers: { 'Content-Type': 'image/jpeg' } })) } };
  GH.photos = async () => { for (const d of Object.values(val('config/devices')?.items || {})) if (d.bild) try { await bild(d.bild) } catch (e) {} };
  const assets = { async upload(b) { const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); const a = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); await api(`${DATEN}/contents/bilder/${id}.jpg`, { method: 'PUT', body: JSON.stringify({ message: 'Foto', content: btoa(s) }) }); await (await caches.open('bilder')).put(new URL('bild/' + id, location.href).href, new Response(b, { headers: { 'Content-Type': 'image/jpeg' } })); return { id } }, async delete(id) { const j = await (await api(`${DATEN}/contents/bilder/${id}.jpg`)).json(); await api(`${DATEN}/contents/bilder/${id}.jpg`, { method: 'DELETE', body: JSON.stringify({ message: 'Foto entfernt', sha: j.sha }) }) } };
  const downloads = { async save({ filename, data }) { const f = new File([data], filename, { type: filename.endsWith('.csv') ? 'text/csv' : 'application/json' }); if (navigator.canShare && navigator.canShare({ files: [f] }) && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ files: [f] }) } catch (e) { if (e.name !== 'AbortError') throw e } return } const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) } };
  window.claude = { use: async n => n === 'db' ? { doc: ref, collection: ref } : n === 'assets' ? assets : n === 'downloads' ? downloads : null };
  addEventListener('online', () => { sync(); GH.garmin() }); addEventListener('offline', () => setState('offline'));
  let seen = Date.now(); document.addEventListener('visibilitychange', () => { if (document.hidden) { seen = Date.now(); if (GH.open()) sync() } else { sync(); if (Date.now() - seen > 6e5) GH.garmin() } });
  if (token) { sync().then(GH.photos); GH.garmin() }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
