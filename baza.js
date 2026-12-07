/* Pjesmarica – spremanje: osnovne pjesme (data/pjesme.json, ako postoje) + pjesme na uređaju (IndexedDB) + postavke (localStorage) */
const Baza = (() => {
  let db = null;
  function otvori() {
    if (db) return Promise.resolve(db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('pjesmarica', 2);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains('pjesme')) r.result.createObjectStore('pjesme', { keyPath: 'id' });
        if (!r.result.objectStoreNames.contains('media')) r.result.createObjectStore('media');
      };
      r.onsuccess = () => { db = r.result; res(db); };
      r.onerror = () => rej(r.error);
    });
  }
  function tx(spremiste, nacin, fn) {
    return otvori().then((d) => new Promise((res, rej) => {
      const t = d.transaction(spremiste, nacin);
      const r = fn(t.objectStore(spremiste));
      t.oncomplete = () => res(r && r.result !== undefined ? r.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    }));
  }
  const mojePjesme = () => tx('pjesme', 'readonly', (s) => s.getAll());
  const spremi = (p) => tx('pjesme', 'readwrite', (s) => s.put(p));
  const spremiSve = (lista) => tx('pjesme', 'readwrite', (s) => { for (const p of lista) s.put(p); });
  const ukloni = (id) => tx('pjesme', 'readwrite', (s) => s.delete(id));

  // snimke se vise ne koriste: stari spremnik na uredjaju isprazni (oslobodi mjesto)
  const ocistiSnimke = () => tx('media', 'readwrite', (s) => s.clear()).catch(() => {});

  const LS = {
    uzmi(k, def) { try { const v = localStorage.getItem('pjesmarica.' + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
    stavi(k, v) { localStorage.setItem('pjesmarica.' + k, JSON.stringify(v)); },
  };

  let osnovnaVerzija = '';
  async function ucitaj() {
    const [osnova, moje] = await Promise.all([
      fetch('data/pjesme.json').then((r) => (r.ok ? r.json() : { pjesme: [] })).catch(() => ({ pjesme: [] })),
      mojePjesme().catch(() => []),
      ocistiSnimke(),
    ]);
    osnovnaVerzija = osnova.verzija || '';
    const mapa = new Map(osnova.pjesme.map((p) => [p.id, p]));
    for (const p of moje) {
      if (p.obrisana) { mapa.delete(p.id); continue; }
      mapa.set(p.id, { ...(mapa.get(p.id) || {}), ...p, mojaPromjena: true });
    }
    return [...mapa.values()];
  }

  async function kopija() {
    return {
      vrsta: 'pjesmarica-kopija', datum: new Date().toISOString(),
      pjesme: await mojePjesme(),
      setliste: LS.uzmi('setliste', []), omiljene: LS.uzmi('omiljene', []),
      tonaliteti: LS.uzmi('tonaliteti', {}), postavke: LS.uzmi('postavke', {}),
    };
  }
  /** Vrati kopiju ili paket: pjesme, set liste (spoji po id), omiljene, tonaliteti. */
  async function vratiKopiju(k) {
    if (k.pjesme && k.pjesme.length) await spremiSve(k.pjesme);
    if (k.setliste) {
      const sad = LS.uzmi('setliste', []);
      const ids = new Set(sad.map((s) => s.id));
      LS.stavi('setliste', [...sad, ...k.setliste.filter((s) => !ids.has(s.id))]);
    }
    if (k.omiljene) LS.stavi('omiljene', [...new Set([...LS.uzmi('omiljene', []), ...k.omiljene])]);
    if (k.tonaliteti) LS.stavi('tonaliteti', { ...LS.uzmi('tonaliteti', {}), ...k.tonaliteti });
  }
  return { ucitaj, spremi, spremiSve, ukloni, mojePjesme, LS, kopija, vratiKopiju,
    get osnovnaVerzija() { return osnovnaVerzija; } };
})();
