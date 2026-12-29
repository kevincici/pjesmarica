/* Pjesmarica – glavna logika */
const App = (() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const BEZ = { č: 'c', ć: 'c', š: 's', ž: 'z', đ: 'd', Č: 'c', Ć: 'c', Š: 's', Ž: 'z', Đ: 'd' };
  const kljuc = (s) => String(s || '').replace(/[čćšžđČĆŠŽĐ]/g, (c) => BEZ[c]).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/dj/g, 'd').replace(/[^a-z0-9]+/g, '');
  const slug = (s) => String(s || '').replace(/[čćšžđČĆŠŽĐ]/g, (c) => BEZ[c]).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pjesma';
  const LS = Baza.LS;

  // ---------- stanje ----------
  let pjesme = [];
  let poId = new Map();
  const filter = { slovo: '', kat: '', trazi: '' };
  let prikazane = [];
  let trenutna = null;        // pjesma
  let kontekstSeta = null;    // { set, indeks }
  const mobitel = () => window.matchMedia('(max-width: 760px)').matches;
  const post = Object.assign({ notacija: 'hr', predznak: 'auto', tema: 'tamna', font: 16, stupci: false, sirina: null, brzina: 3, fontScena: 20, scenaAuto: true }, LS.uzmi('postavke', {}));
  if (!LS.uzmi('noir', 0)) { post.tema = 'tamna'; LS.stavi('postavke', post); LS.stavi('noir', 1); } // Noir: jednom na tamno, poslije vrijedi moj izbor
  const IZGLED_ZADANO = { poz: 'tema', tekst: 'auto', akord: 'auto', debeliTekst: false, debeliAkordi: true };
  post.izgled = Object.assign({}, IZGLED_ZADANO, post.izgled || {});
  if (post.sirina === null) post.sirina = mobitel();
  let omiljene = new Set(LS.uzmi('omiljene', []));
  let tonaliteti = LS.uzmi('tonaliteti', {});
  let setliste = LS.uzmi('setliste', []);
  const spremiPost = () => LS.stavi('postavke', post);
  const spremiSetove = () => LS.stavi('setliste', setliste);

  // ---------- akordi ----------
  // Oblikovanje: **podebljano**, __kurziv__, ==istaknuto==. Oznake se uklanjaju prije poravnanja akorda.
  const OZNAKE_OBLIKA = { '**': 'b', '__': 'i', '==': 'm' };
  function oblikujRed(red) {
    let out = ''; const otv = {}; const raspon = [];
    for (let i = 0; i < red.length;) {
      const t = red.substr(i, 2), k = OZNAKE_OBLIKA[t];
      if (k) {
        if (otv[k] != null) { if (out.length > otv[k]) raspon.push({ od: otv[k], do: out.length, s: k }); otv[k] = null; i += 2; continue; }
        if (red.indexOf(t, i + 2) > i + 2) { otv[k] = out.length; i += 2; continue; }
      }
      out += red[i]; i++;
    }
    return { out, raspon };
  }
  function oblikuj(tekst) {
    if (!/\*\*|__|==/.test(tekst)) return { cist: tekst, oblik: null };
    const redovi = tekst.split('\n').map(oblikujRed);
    return { cist: redovi.map((r) => r.out).join('\n'), oblik: redovi.map((r) => r.raspon) };
  }
  const cistTekst = (t) => oblikuj(t).cist;
  // dijelovi reda s oblikom: [{t, b, i, m}]
  function segmenti(linija, raspon) {
    if (!raspon || !raspon.length) return [{ t: linija }];
    const st = [...linija].map(() => ({}));
    for (const r of raspon) for (let i = r.od; i < r.do && i < st.length; i++) st[i][r.s] = true;
    const out = [];
    for (let i = 0; i < linija.length; i++) {
      const o = st[i] || {}, z = out[out.length - 1];
      if (z && !!z.b === !!o.b && !!z.i === !!o.i && !!z.m === !!o.m) z.t += linija[i];
      else out.push({ t: linija[i], b: o.b, i: o.i, m: o.m });
    }
    return out;
  }
  const analize = new Map();
  function analiza(p) {
    const k = p.id + '|' + p.tekst.length + '|' + p.tekst.slice(0, 40);
    if (!analize.has(k)) { const o = oblikuj(p.tekst); const a = Akordi.analiziraj(o.cist); a.oblik = o.oblik; analize.set(k, a); }
    return analize.get(k);
  }
  const opcijeAkorda = () => ({ notacija: post.notacija, predznak: post.predznak === 'auto' ? undefined : post.predznak, predznakRucno: post.predznak !== 'auto' });
  const transponirano = (p, pomak) => { const a = analiza(p); const t = Akordi.transponiraj(a, pomak || 0, opcijeAkorda()); t.oblik = a.oblik; return t; };
  const kljucPjesme = (p, pomak) => Akordi.tonalitet(analiza(p), pomak || 0, opcijeAkorda()) || '–';
  const predznakPomaka = (n) => (n > 0 ? '+' + n : String(n));
  function infoRed(p, pomak) {
    const d = ['Tonalitet: ' + kljucPjesme(p, pomak)];
    if (pomak) d.push('transponirano ' + predznakPomaka(pomak));
    if (p.kategorije && p.kategorije.length) d.push(p.kategorije.join(', '));
    return d.join(' · ');
  }
  function htmlTeksta(t) {
    const blokovi = [];
    let blok = [];
    t.forEach((l, i) => {
      if (l.vrsta === 'prazno') { if (blok.length) { blokovi.push(blok); blok = []; } return; }
      const raspon = t.oblik && l.vrsta !== 'akordi' && t.oblik[i];
      const sadrzaj = raspon && raspon.length
        ? segmenti(l.linija, raspon).map((d) => { let h = esc(d.t); if (d.b) h = '<b>' + h + '</b>'; if (d.i) h = '<i>' + h + '</i>'; if (d.m) h = '<mark>' + h + '</mark>'; return h; }).join('')
        : l.dijelovi ? l.dijelovi.map((d) => (d.akord ? `<span class="ch">${esc(d.t)}</span>` : esc(d.t))).join('') : esc(l.linija);
      blok.push(`<div class="ln${l.vrsta === 'akordi' ? ' ak' : ''}">${sadrzaj}</div>`);
    });
    if (blok.length) blokovi.push(blok);
    return blokovi.map((b) => `<div class="blok">${b.join('')}</div>`).join('');
  }

  // ---------- popis ----------
  const SLOVA = ['A', 'B', 'C', 'Č', 'Ć', 'D', 'Dž', 'Đ', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'Lj', 'M', 'N', 'Nj', 'O', 'P', 'R', 'S', 'Š', 'T', 'U', 'V', 'Z', 'Ž', '#'];
  function pocetnoSlovo(n) {
    const s = String(n || '').trim();
    const dva = s.slice(0, 2).toLowerCase();
    if (dva === 'dž') return 'Dž';
    if (dva === 'lj') return 'Lj';
    if (dva === 'nj') return 'Nj';
    const c = s.charAt(0).toLocaleUpperCase('hr');
    return SLOVA.includes(c) ? c : '#';
  }
  function crtajSlova() {
    $('#slova').innerHTML = `<button data-s="" class="sve${filter.slovo ? '' : ' aktivno'}" title="Sva slova">Sve</button>` + SLOVA.map((s) => `<button data-s="${s}" class="${filter.slovo === s ? 'aktivno' : ''}">${s}</button>`).join('');
  }
  function crtajFiltere() {
    const broj = {};
    for (const p of pjesme) for (const k of p.kategorije || []) broj[k] = (broj[k] || 0) + 1;
    const RED = ['Tamburaške', 'Zabavne', 'Narodne']; // stalni redoslijed, ostale po broju pjesama
    const rang = (k) => (RED.includes(k) ? RED.indexOf(k) : 99);
    const kat = Object.keys(broj).sort((a, b) => rang(a) - rang(b) || broj[b] - broj[a]);
    const bez = pjesme.filter((p) => !(p.kategorije || []).length).length;
    const moje = kat.includes('Moje pjesme') ? [['Moje pjesme', 'Moje pjesme', broj['Moje pjesme']]] : [];
    const tabovi = [['', 'Sve pjesme', pjesme.length], ['★', '★ Omiljene', omiljene.size], ...moje, ...kat.filter((k) => k !== 'Moje pjesme').map((k) => [k, k, broj[k]])];
    if (bez) tabovi.push(['-', 'Ostalo', bez]);
    $('#filteri').innerHTML = tabovi.map(([v, n, b]) => `<button class="tab${filter.kat === v ? ' aktivno' : ''}" data-k="${esc(v)}" role="tab" aria-selected="${filter.kat === v}">${esc(n)}<span class="broj">${b}</span></button>`).join('');
    const akt = $('#filteri .aktivno');
    if (akt && akt.scrollIntoView) akt.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('#kategorije-lista').innerHTML = kat.map((k) => `<option value="${esc(k)}">`).join('');
    $('#izvodjaci').innerHTML = [...new Set(pjesme.map((p) => p.izvodjac).filter(Boolean))].sort().map((i) => `<option value="${esc(i)}">`).join('');
  }
  // ---------- pretraga ----------
  // Svaka upisana riječ mora biti početak neke riječi (naslov, izvođač ili stih); bez kvačica, velikih slova i akorda.
  const rijeci = (s) => String(s || '').replace(/[čćšžđČĆŠŽĐ]/g, (c) => BEZ[c]).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/dj/g, 'd').split(/[^a-z0-9]+/).filter(Boolean);
  function indeks(p) {
    if (p._ix && p._ix.tekst === p.tekst && p._ix.naslov === p.naslov && p._ix.izv === p.izvodjac) return p._ix;
    const stihovi = analiza(p).filter((l) => l.vrsta === 'tekst').map((l) => l.linija.trim()).filter(Boolean);
    const sr = stihovi.map(rijeci);
    const sve = new Set(); for (const r of sr) for (const w of r) sve.add(w);
    p._ix = { tekst: p.tekst, naslov: p.naslov, izv: p.izvodjac, n: rijeci(p.naslov), nk: kljuc(p.naslov), a: rijeci(p.izvodjac), stihovi, sr, sve: [...sve], tk: sr.map((r) => r.join('')), tr: sr.map((r) => ' ' + r.join(' ')) };
    return p._ix;
  }
  const imaPocetak = (lista, q) => lista.some((w) => w.startsWith(q));
  function blizu(a, b) { // najviše jedna greška (zamjena, višak ili manjak slova)
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, gr = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++gr > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return gr + (a.length - i) + (b.length - j) <= 1;
  }
  // Koliko riječ iz pjesme odgovara upisanoj: 1 = isti početak, manje = drugi nastavak, ijekavica/ekavica ili tipfeler, 0 = ne.
  const ekav = (w) => w.replace(/ije|je/g, 'e');
  function slicnost(w, q) {
    if (w.startsWith(q)) return 1;
    if (q.length < 4 || w[0] !== q[0]) return 0;
    const we = ekav(w), qe = ekav(q);
    if (qe.length >= 3 && we.startsWith(qe)) return 0.9; // mlijeko / mleko
    if (q.length < 5) return w.length === 4 && w.slice(0, 3) === q.slice(0, 3) ? 0.7 : 0; // ruza / ruzo
    let z = 0; while (z < we.length && z < qe.length && we[z] === qe[z]) z++;
    if (z >= Math.max(4, qe.length - 2) && we.length - z <= 3) return 0.8; // djevojko / djevojka
    return blizu(w, q) || blizu(w.slice(0, q.length), q) ? 0.6 : 0;
  }
  function ocijeni(p, qw, qk, sl, tez) {
    const ix = indeks(p);
    if (ix.nk.startsWith(qk)) return { b: 1000 - ix.nk.length };
    if (qw.every((q) => imaPocetak(ix.n, q))) return { b: 800 - ix.n.length };
    if (ix.nk.includes(qk) && qk.length >= 3) return { b: 700 };
    if (qw.every((q) => imaPocetak(ix.n, q) || imaPocetak(ix.a, q))) return { b: 600 };
    if (qk.length < 3) return null;
    // fraza u stihu (npr. "ajde jano konja"), i kad prelazi u sljedeći redak
    const qf = ' ' + qw.join(' ');
    let r = ix.tr.findIndex((t) => t.includes(qf));
    if (r >= 0) return { b: r === 0 ? 450 : 440, red: ix.stihovi[r] };
    if (qw.length > 1) {
      r = ix.tr.findIndex((t, i) => i + 1 < ix.tr.length && (t + ix.tr[i + 1]).includes(qf));
      if (r >= 0) return { b: 430, red: ix.stihovi[r] + ' / ' + ix.stihovi[r + 1] };
    }
    // naslov ili izvođač s tipfelerom / drugim nastavkom
    if (qw.every((q) => [...ix.n, ...ix.a].some((w) => sl(w, q)))) return { b: 420 };
    if (qk.length >= 5) {
      r = ix.tk.findIndex((t) => t.includes(qk));
      if (r >= 0) return { b: 410, red: ix.stihovi[r] };
    }
    // riječi bilo gdje u pjesmi, bilo kojim redom; kod 3+ riječi smije koja i faliti (rjeđe riječi vrijede više)
    const naj = (lista, q) => { let m = 0; for (const w of lista) { const x = sl(w, q); if (x > m) { m = x; if (m === 1) break; } } return m; };
    let ima = 0, uk = 0, pogodenih = 0;
    qw.forEach((q, i) => { const m = Math.max(naj(ix.sve, q), naj(ix.n, q), naj(ix.a, q)); if (m) pogodenih++; ima += m * tez[i]; uk += tez[i]; });
    if (pogodenih < qw.length && (qw.length < 3 || pogodenih < 2 || ima / uk < 0.6)) return null;
    let najR = -1, najV = 0;
    ix.sr.forEach((w, i) => {
      let v = 0;
      qw.forEach((q, k) => { v += tez[k] * Math.max(naj(w, q), i + 1 < ix.sr.length ? 0.7 * naj(ix.sr[i + 1], q) : 0); });
      if (v > najV + 1e-9) { najV = v; najR = i; }
    });
    if (najR < 0) return null;
    return { b: 100 + 120 * (ima / uk) + 180 * (najV / uk), red: ix.stihovi[najR] };
  }
  function trazi(lista, upit) {
    const qw = [...new Set(rijeci(upit))], qk = rijeci(upit).join('');
    if (!qk) return lista.map((p) => ({ p }));
    const pamti = new Map(qw.map((q) => [q, new Map()]));
    const sl = (w, q) => { const m = pamti.get(q); let v = m.get(w); if (v === undefined) { v = slicnost(w, q); m.set(w, v); } return v; };
    // rijetka riječ ("konja") govori više od česte ("je", "ljubav")
    const tez = qw.map((q) => { let n = 0; for (const p of lista) if (imaPocetak(indeks(p).sve, q)) n++; return 0.3 + Math.log((lista.length + 1) / (n + 1)); });
    const rez = [];
    for (const p of lista) { const o = ocijeni(p, qw, qk, sl, tez); if (o) rez.push({ p, ...o }); }
    rez.sort((a, b) => b.b - a.b || a.p.naslov.localeCompare(b.p.naslov, 'hr'));
    return rez;
  }
  function oznaciRijeci(tekst, upit) {
    const qw = rijeci(upit);
    if (!qw.length) return esc(tekst);
    return String(tekst).split(/([\p{L}\p{N}]+)/u).map((dio, i) => {
      if (i % 2 === 0) return esc(dio);
      const w = rijeci(dio)[0] || '';
      return w && qw.some((q) => slicnost(w, q)) ? '<mark>' + esc(dio) + '</mark>' : esc(dio);
    }).join('');
  }
  function kategorijaPopis() {
    let lista = pjesme;
    if (filter.kat === '★') lista = lista.filter((p) => omiljene.has(p.id));
    else if (filter.kat === '-') lista = lista.filter((p) => !(p.kategorije || []).length);
    else if (filter.kat) lista = lista.filter((p) => (p.kategorije || []).includes(filter.kat));
    return lista;
  }
  let rezultati = [];   // [{p, b, red}]
  let izDrugih = 0;     // koliko je pogodaka iz drugih kategorija (na kraju popisa)
  let ponuda = [];      // prijedlozi ispod tražilice: naslovi + pogoci u tekstu
  function filtriraj() {
    let lista = kategorijaPopis();
    izDrugih = 0;
    if (filter.trazi.trim()) {
      // traži uvijek u svim pjesmama; odabrana kategorija ide prva, ostale iza nje
      const sve = trazi(pjesme, filter.trazi);
      const naslovi = sve.filter((r) => !r.red), stihovi = sve.filter((r) => r.red);
      const brN = Math.min(naslovi.length, Math.max(5, 10 - stihovi.length));
      ponuda = [...naslovi.slice(0, brN), ...stihovi.slice(0, 10 - brN)];
      if (lista === pjesme) rezultati = sve;
      else {
        const uKat = new Set(lista);
        const ovdje = sve.filter((r) => uKat.has(r.p)), drugdje = sve.filter((r) => !uKat.has(r.p));
        izDrugih = drugdje.length;
        rezultati = [...ovdje, ...drugdje];
      }
    } else {
      if (filter.slovo) lista = lista.filter((p) => pocetnoSlovo(p.naslov) === filter.slovo);
      rezultati = lista.map((p) => ({ p }));
      ponuda = [];
    }
    prikazane = rezultati.map((r) => r.p);
    return rezultati;
  }
  const oblikBroja = (n, jedan, dva, pet) => (n % 10 === 1 && n % 100 !== 11 ? jedan : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? dva : pet);
  const brojPjesama = (n) => `${n} ${oblikBroja(n, 'pjesma', 'pjesme', 'pjesama')}`;
  // novi odabir kategorije ili slova: popis od početka; na mobitelu i otvori popis
  function odaberi(promjena) {
    Object.assign(filter, promjena);
    if (promjena.trazi === '') $('#trazi').value = '';
    crtajSlova(); crtajFiltere(); crtajListu();
    $('#lista').scrollTop = 0;
    $('#popis').classList.remove('bljesak'); void $('#popis').offsetWidth; $('#popis').classList.add('bljesak'); // pokaži gdje se promijenilo
    if (mobitel()) location.hash = '#/popis';
  }
  // nova kategorija uvijek pokaže cijelu kategoriju (slovo se poništi); „Sve pjesme“ poništi i traženje
  const odaberiKategoriju = (kat) => odaberi(kat ? { kat, slovo: '' } : { kat, slovo: '', trazi: '' });
  function crtajListu() {
    const lista = filtriraj();
    const q = filter.trazi.trim();
    $('#g-makni-filter').hidden = !filter.slovo;
    $('#g-makni-filter').textContent = `Slovo ${filter.slovo} ✕`;
    $('#broj').textContent = brojPjesama(lista.length) + (izDrugih ? ` (${izDrugih} iz drugih kategorija)` : '');
    $('#lista').innerHTML = lista.length ? lista.slice(0, 400).map(({ p, red }, i) => `${izDrugih && i === lista.length - izDrugih ? '<li class="skupina-l">Iz drugih kategorija</li>' : ''}<li><a href="#/p/${encodeURIComponent(p.id)}" data-id="${esc(p.id)}" class="${trenutna && trenutna.id === p.id ? 'odabrano' : ''}"><span class="n">${q ? oznaciRijeci(p.naslov, q) : esc(p.naslov)}</span>${omiljene.has(p.id) ? '<span class="z">★</span>' : ''}<span class="i">${q ? oznaciRijeci(p.izvodjac || '', q) : esc(p.izvodjac || '')}</span>${red ? `<span class="stih">… ${oznaciRijeci(red, q)}</span>` : ''}</a></li>`).join('')
      : `<li class="prazno">${q ? 'Ništa nije pronađeno za „' + esc(q) + '“. Probaj neku drugu riječ iz pjesme.' : 'Nema pjesama za ovaj odabir.'}</li>`;
    crtajPrijedloge();
    crtajListanje(); // drugi popis = druga prethodna i sljedeća
  }

  let prijedlogIndeks = -1;
  function crtajPrijedloge() {
    const box = $('#prijedlozi'), inp = $('#trazi');
    const q = filter.trazi.trim();
    if (!q || document.activeElement !== inp) { box.hidden = true; inp.setAttribute('aria-expanded', 'false'); return; }
    const top = ponuda;
    const skupina = (i) => { const t = !!top[i].red; return i === 0 || t !== !!top[i - 1].red ? `<div class="skupina-p">${t ? 'U tekstu pjesme' : 'Naslov ili izvođač'}</div>` : ''; };
    prijedlogIndeks = Math.min(prijedlogIndeks, top.length - 1);
    box.innerHTML = top.length
      ? top.map(({ p, red }, i) => `${skupina(i)}<a href="#/p/${encodeURIComponent(p.id)}" role="option" class="${i === prijedlogIndeks ? 'aktivno' : ''}" data-i="${i}"><b>${oznaciRijeci(p.naslov, q)}</b><small>${esc(p.izvodjac || (p.kategorije || [])[0] || '')}</small>${red ? `<span>… ${oznaciRijeci(red, q)}</span>` : ''}</a>`).join('')
        + (rezultati.length > top.length ? `<div class="vise">još ${rezultati.length - top.length} u popisu · Enter otvara prvu</div>` : '')
      : '<div class="vise">Ništa nije pronađeno</div>';
    box.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
  }

  // ---------- izgled teksta (pozadina, boje, podebljano) ----------
  const POZADINE = {
    tema: { n: 'Kao aplikacija', c: 'linear-gradient(135deg,#f4f5f4 50%,#171a18 50%)' },
    bijela: { n: 'Bijela (kao Word)', c: '#ffffff', tamna: false },
    krem: { n: 'Krem', c: '#f4f5f4', tamna: false },
    siva: { n: 'Tamno siva', c: '#171a18', tamna: true },
    crna: { n: 'Crna', c: '#000000', tamna: true },
  };
  const BOJE_TEKSTA = { auto: { n: 'Automatski' }, crna: { n: 'Crna', c: '#111111' }, graf: { n: 'Grafit', c: '#181b19' }, svsiva: { n: 'Svijetlo siva', c: '#d5d7d4' }, bijela: { n: 'Bijela', c: '#ffffff' } };
  const BOJE_AKORDA = {
    auto: { n: 'Kadulja (zadano)', s: '#47573f', t: '#a3b899' }, zelena: { n: 'Zelena', s: '#15803d', t: '#86efac' },
    plava: { n: 'Plava', s: '#1d4ed8', t: '#93c5fd' }, crvena: { n: 'Crvena', s: '#b91c1c', t: '#fca5a5' },
    narancasta: { n: 'Narančasta', s: '#c2410c', t: '#fdba74' }, zuta: { n: 'Žuta', s: '#a16207', t: '#fde047' },
  };
  const temaTamna = () => post.tema === 'tamna' || (post.tema === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  function bojeIzgleda(zaScenu) {
    const iz = post.izgled, poz = POZADINE[iz.poz] || POZADINE.tema;
    const tamna = poz.tamna != null ? poz.tamna : (zaScenu ? true : temaTamna());
    const v = {};
    if (poz.tamna != null) {
      v['--pj-poz'] = poz.c;
      Object.assign(v, tamna ? { '--tekst': '#eef0ee', '--tekst2': '#b4bab5', '--povrsina2': '#222624', '--rub': '#333835' } : { '--tekst': '#1d1e20', '--tekst2': '#565c58', '--povrsina2': '#eceeec', '--rub': '#d8dbd8' });
    }
    const bt = BOJE_TEKSTA[iz.tekst];
    v['--pj-tekst'] = bt && bt.c ? bt.c : '';
    const ba = BOJE_AKORDA[iz.akord] || BOJE_AKORDA.auto;
    v['--akord'] = tamna ? ba.t : ba.s;
    v['--pj-tezina'] = iz.debeliTekst ? '700' : '400';
    v['--pj-tezina-ak'] = iz.debeliAkordi ? '800' : '500';
    return { v, tamna };
  }
  function primijeniIzgled() {
    for (const [el, scena] of [[$('#pjesma'), false], [$('#scena'), true], [$('#u-pregled'), false]]) {
      if (!el) continue;
      const { v } = bojeIzgleda(scena);
      for (const [k, x] of Object.entries(v)) { if (x) el.style.setProperty(k, x); else el.style.removeProperty(k); }
      if (!v['--pj-poz']) ['--pj-poz', '--tekst', '--tekst2', '--povrsina2', '--rub'].forEach((k) => el.style.removeProperty(k));
    }
    const tamna = bojeIzgleda(false).tamna;
    const iz = post.izgled;
    $$('[data-izgled="poz"]').forEach((b) => { b.innerHTML = Object.entries(POZADINE).map(([k, o]) => `<button type="button" class="boja${iz.poz === k ? ' aktivno' : ''}" data-v="${k}" title="${o.n}" aria-label="${o.n}" style="background:${o.c}"></button>`).join(''); });
    $$('[data-izgled="tekst"]').forEach((b) => { b.innerHTML = Object.entries(BOJE_TEKSTA).map(([k, o]) => `<button type="button" class="boja${iz.tekst === k ? ' aktivno' : ''}${k === 'auto' ? ' auto' : ''}" data-v="${k}" title="${o.n}" aria-label="${o.n}" style="${o.c ? 'background:' + o.c : ''}">${k === 'auto' ? 'A' : ''}</button>`).join(''); });
    $$('[data-izgled="akord"]').forEach((b) => { b.innerHTML = Object.entries(BOJE_AKORDA).map(([k, o]) => `<button type="button" class="boja${iz.akord === k ? ' aktivno' : ''}" data-v="${k}" title="${o.n}" aria-label="${o.n}" style="background:${tamna ? o.t : o.s}"></button>`).join(''); });
    $$('button[data-izgled="debeliTekst"]').forEach((b) => b.classList.toggle('aktivno', iz.debeliTekst));
    $$('button[data-izgled="debeliAkordi"]').forEach((b) => b.classList.toggle('aktivno', iz.debeliAkordi));
  }

  // ---------- prikaz pjesme ----------
  let sirinaZnaka = 0;
  function omjerZnaka() {
    if (sirinaZnaka) return sirinaZnaka;
    const c = document.createElement('canvas').getContext('2d');
    c.font = '100px ' + getComputedStyle(document.documentElement).getPropertyValue('--mono');
    sirinaZnaka = c.measureText('MMMMMMMMMM').width / 1000;
    return sirinaZnaka;
  }
  function prilagodiFont(el, okvir, osnovni, stupci, prilagodi) {
    let vel = osnovni;
    if (prilagodi) {
      const maks = Math.max(10, ...[...el.querySelectorAll('.ln')].map((l) => l.textContent.length));
      const sirina = (okvir.clientWidth - 8) / (stupci ? 2 : 1) - (stupci ? 30 : 0);
      vel = Math.min(osnovni, Math.max(11, Math.floor(sirina / (maks * omjerZnaka()))));
    }
    el.style.fontSize = vel + 'px';
  }
  function pomakTrenutne() {
    if (!trenutna) return 0;
    if (kontekstSeta) return kontekstSeta.set.stavke[kontekstSeta.indeks].pomak || 0;
    return tonaliteti[trenutna.id] || 0;
  }
  const normPomak = (n) => { n = ((n % 12) + 12) % 12; return n > 6 ? n - 12 : n; }; // -5 … +6
  function postaviPomak(n) {
    n = normPomak(n);
    if (kontekstSeta) { kontekstSeta.set.stavke[kontekstSeta.indeks].pomak = n; spremiSetove(); }
    else { if (n) tonaliteti[trenutna.id] = n; else delete tonaliteti[trenutna.id]; LS.stavi('tonaliteti', tonaliteti); }
    crtajPjesmu();
    if (!$('#scena').hidden) crtajScenu();
  }
  function crtajPjesmu() {
    const p = trenutna;
    if (!p) return;
    const pomak = pomakTrenutne();
    $('#p-izvodjac').textContent = p.izvodjac || '';
    $('#p-naslov').textContent = p.naslov;
    $('#p-natrag').href = kontekstSeta ? '#/set/' + kontekstSeta.set.id : '#/popis';
    const oz = [...(p.kategorije || []), ...(p.oznake || [])];
    if (kontekstSeta) oz.unshift(`Set: ${kontekstSeta.set.naziv} · ${kontekstSeta.indeks + 1}/${kontekstSeta.set.stavke.length}`);
    $('#p-oznake').innerHTML = oz.map((o) => `<span class="oznaka">${esc(o)}</span>`).join('');
    $('#p-fav').classList.toggle('aktivno', omiljene.has(p.id));
    oznaciUSetu();
    const t = transponirano(p, pomak);
    const el = $('#p-tekst');
    el.className = 'tekst' + (post.stupci ? ' stupci' : '');
    el.innerHTML = htmlTeksta(t);
    prilagodiFont(el, $('#p-tekst-okvir'), post.font, post.stupci, post.sirina);
    $('#p-akordi').innerHTML = Akordi.korišteniAkordi(t).map((a) => `<b>${esc(a)}</b>`).join(' ') || '–';
    $('#k-pomak').textContent = pomak ? predznakPomaka(pomak) : '0';
    $('#k-kljuc').textContent = kljucPjesme(p, pomak);
    $$('#k-notacija button').forEach((b) => b.classList.toggle('aktivno', b.dataset.v === post.notacija));
    $$('#k-predznak button').forEach((b) => b.classList.toggle('aktivno', b.dataset.v === post.predznak));
    $('#k-stupci').classList.toggle('aktivno', post.stupci);
    $('#k-sirina').checked = post.sirina;
    $('#k-brzina').textContent = post.brzina;
    sinkAlati();
    // slične pjesme (isti izvođač, inače ista kategorija)
    let slicne = p.izvodjac ? pjesme.filter((x) => x.izvodjac === p.izvodjac && x.id !== p.id) : [];
    let naslovS = p.izvodjac || '';
    if (slicne.length < 3 && (p.kategorije || [])[0]) { slicne = pjesme.filter((x) => (x.kategorije || []).includes(p.kategorije[0]) && x.id !== p.id); naslovS = p.kategorije[0]; }
    $('#slicne-naslov').textContent = naslovS ? 'Još: ' + naslovS : 'Još pjesama';
    $('#slicne').innerHTML = slicne.slice(0, 60).map((x) => `<li><a href="#/p/${encodeURIComponent(x.id)}">${esc(x.naslov)}</a></li>`).join('');
  }

  // ===== Fokus: samo zaglavlje, pjesma i listanje; alati u tankoj traci =====
  function sinkAlati() {
    $('#f-pomak').textContent = $('#k-pomak').textContent;
    $('#f-kljuc').textContent = $('#k-kljuc').textContent;
    $('#f-stupci').classList.toggle('aktivno', !!post.stupci);
    $('#f-sirina').checked = !!post.sirina;
    $('#f-brzina').textContent = post.brzina;
  }
  function primijeniFokus() {
    const b = document.body;
    const bio = b.classList.contains('fokus');
    b.classList.toggle('fokus', !!post.fokus && !$('#pjesma').hidden);
    b.classList.toggle('alati-otvoreni', !!post.alati);
    $('#p-fokus').classList.toggle('aktivno', !!post.fokus);
    $('#g-alati').setAttribute('aria-expanded', String(!!post.alati));
    $('#g-alati').classList.toggle('otvoreno', !!post.alati);
    if (trenutna && bio !== b.classList.contains('fokus')) crtajPjesmu(); // širina se promijenila (Prilagodi širini)
  }
  function prebaciFokus(da) {
    post.fokus = da === undefined ? !post.fokus : da;
    spremiPost();
    primijeniFokus();
  }

  function otvoriPjesmu(id, set, indeks) {
    const p = poId.get(id);
    if (!p) { poruka('Pjesma nije pronađena'); location.hash = '#/'; return; }
    zaustaviSkrol();
    pokazi('pjesma');
    trenutna = p;
    kontekstSeta = set ? { set, indeks } : null;
    primijeniFokus();
    crtajPjesmu();
    crtajListanje();
    $('#pjesma-okvir').scrollTop = 0;
    $('#tijelo').scrollTop = 0;
    $$('#lista a').forEach((a) => a.classList.toggle('odabrano', a.dataset.id === id));
    const sel = $(`#lista a[data-id="${CSS.escape(id)}"]`);
    if (sel && !mobitel()) sel.scrollIntoView({ block: 'nearest' });
    LS.stavi('zadnje', [id, ...LS.uzmi('zadnje', []).filter((x) => x !== id)].slice(0, 8));
    document.title = p.naslov + ' – Pjesmarica';
  }

  function pokazi(sto) {
    $('#pocetna').hidden = sto !== 'pocetna' && sto !== 'popis';
    $('#pjesma').hidden = sto !== 'pjesma';
    $('#setliste').hidden = sto !== 'setliste';
    $('#kontrole').hidden = sto !== 'pjesma';
    $('#listanje').hidden = sto !== 'pjesma';
    $('#tijelo').classList.toggle('bez-kontrola', sto !== 'pjesma');
    document.body.classList.toggle('otvoreno', sto !== 'popis'); // mobitel: popis ili sve ostalo
    document.body.classList.toggle('fokus', sto === 'pjesma' && !!post.fokus); // fokus samo dok je pjesma otvorena
    trenutna = null;
    kontekstSeta = null;
    if (sto !== 'pjesma') { zaustaviSkrol(); $$('#lista a.odabrano').forEach((a) => a.classList.remove('odabrano')); document.title = 'Pjesmarica'; }
  }

  const IKONE = {
    note: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    lista: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    zvijezda: '<path d="M12 17.3l-6.2 3.7 1.6-7L2 9.3l7.1-.6L12 2l2.9 6.7 7.1.6-5.4 4.7 1.6 7z"/>',
    kocka: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.2"/><circle cx="16" cy="16" r="1.2"/><circle cx="12" cy="12" r="1.2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    uvoz: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    tablet: '<rect x="5" y="2.5" width="14" height="19" rx="2"/><path d="M11 18.5h2"/>',
    ispis: '<path d="M6 2.5h8l4 4v15H6zM14 2.5v4h4M9 12h6M9 16h6"/>',
    postavke: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  };
  function crtajPocetnu() {
    const pl = (akcija, ikona, naslov, opis, klasa = '') => `<button class="plocica ${klasa}" data-akcija="${esc(akcija)}">${ikona ? `<i class="pl-ikona"><svg viewBox="0 0 24 24">${IKONE[ikona]}</svg></i>` : ''}<b>${esc(naslov)}</b><span>${esc(opis)}</span></button>`;
    const okvir = $('#pocetna-plocice');
    if (!pjesme.length) {
      okvir.innerHTML = `<h1>Dobro došli u Pjesmaricu</h1><p>Na ovom uređaju još nema pjesama. Učitaj paket .zip s PC-a (tamo: Postavke → Izvezi paket) i nakon toga sve radi i bez interneta.</p>
        <div class="plocice">${pl('uvoz', 'uvoz', 'Učitaj paket pjesama', 'Odaberi .zip s PC-a', 'glavna')}${pl('nova', 'plus', 'Nova pjesma', 'Upiši je sam')}</div>`;
      return;
    }
    const zadnje = LS.uzmi('zadnje', []).map((id) => poId.get(id)).filter(Boolean).slice(0, 6);
    const kategorije = $$('#filteri .tab').filter((t) => t.dataset.k && t.dataset.k !== '★').map((t) => [t.dataset.k, t.firstChild.textContent, +t.querySelector('.broj').textContent]);
    okvir.innerHTML = `<h1>Što ćemo svirati?</h1>
      <div class="plocice">
        ${pl('kat:', 'note', 'Sve pjesme', brojPjesama(pjesme.length), 'glavna')}
        ${pl('setliste', 'lista', 'Set liste', setliste.length ? `${setliste.length} ${oblikBroja(setliste.length, 'lista', 'liste', 'lista')} za nastupe` : 'Složi popis za nastup', 'glavna')}
        ${pl('kat:★', 'zvijezda', 'Omiljene', omiljene.size ? brojPjesama(omiljene.size) : 'Pjesme koje označiš zvjezdicom', 'glavna')}
        ${pl('nasumicna', 'kocka', 'Nasumična pjesma', 'Neka aplikacija izabere', 'glavna')}
      </div>
      ${zadnje.length ? `<h2>Zadnje otvorene</h2><div class="plocice niske">${zadnje.map((p) => `<a class="plocica" href="#/p/${encodeURIComponent(p.id)}"><b>${esc(p.naslov)}</b>${p.izvodjac ? `<span>${esc(p.izvodjac)}</span>` : ''}</a>`).join('')}</div>` : ''}
      <h2>Dodaj, izvezi, podesi</h2>
      <div class="plocice">
        ${pl('nova', 'plus', 'Nova pjesma', 'Upiši tekst i akorde')}
        ${pl('uvoz', 'uvoz', 'Uvoz', 'Word, tekst ili paket .zip')}
        ${pl('paket', 'tablet', 'Prebaci na tablet', 'Sve pjesme i set liste u jednom paketu')}
        ${pl('izvoz', 'ispis', 'Word i PDF', 'Izvezi pjesme iz popisa')}
        ${pl('postavke', 'postavke', 'Postavke', 'Izgled, akordi, sigurnosna kopija')}
      </div>
      ${kategorije.length ? `<h2>Kategorije</h2><div class="plocice niske">${kategorije.map(([k, n, b]) => pl('kat:' + k, '', n, brojPjesama(b))).join('')}</div>` : ''}`;
  }

  // ---------- automatski skrol ----------
  let skrol = null;
  function skrolKontejner() {
    if (!$('#scena').hidden) return $('#s-tekst-okvir');
    for (const el of [$('#pjesma-okvir'), $('#tijelo')]) if (el && el.scrollHeight > el.clientHeight + 4 && getComputedStyle(el).overflowY !== 'visible') return el;
    return $('#pjesma-okvir');
  }
  function pokreniSkrol() {
    zaustaviSkrol();
    const el = skrolKontejner();
    let zadnje = performance.now(), ostatak = 0;
    const korak = (t) => {
      const px = (t - zadnje) / 1000 * (6 + post.brzina * 7) + ostatak;
      zadnje = t;
      const cijeli = Math.floor(px);
      ostatak = px - cijeli;
      if (cijeli) el.scrollTop += cijeli;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) { zaustaviSkrol(); return; }
      skrol = requestAnimationFrame(korak);
    };
    skrol = requestAnimationFrame(korak);
    for (const id of ['#k-skrol', '#s-skrol', '#f-skrol']) { $(id).classList.add('aktivno'); $(id).textContent = '❚❚'; }
  }
  function zaustaviSkrol() {
    if (skrol) cancelAnimationFrame(skrol);
    skrol = null;
    for (const id of ['#k-skrol', '#s-skrol', '#f-skrol']) { $(id).classList.remove('aktivno'); $(id).textContent = '▶'; }
  }
  const prebaciSkrol = () => (skrol ? zaustaviSkrol() : pokreniSkrol());

  // ---------- na sceni ----------
  let budnost = null;
  function susjedna(smjer) {
    if (!trenutna) return null;
    if (kontekstSeta) {
      const i = kontekstSeta.indeks + smjer;
      if (i < 0 || i >= kontekstSeta.set.stavke.length) return null;
      return { id: kontekstSeta.set.stavke[i].id, set: kontekstSeta.set, indeks: i };
    }
    const { lista, i } = redListanja();
    const n = lista[i + smjer];
    return i >= 0 && n ? { id: n.id } : null;
  }
  // Lista se po prikazanom popisu; ako otvorena pjesma nije u njemu (npr. nasumična), po cijeloj pjesmarici.
  function redListanja() {
    const nadji = (l) => l.findIndex((p) => p.id === trenutna.id);
    const i = nadji(prikazane);
    return i >= 0 ? { lista: prikazane, i, popis: true } : { lista: pjesme, i: nadji(pjesme), popis: false };
  }
  function crtajListanje() {
    $('#listanje').hidden = !trenutna || $('#pjesma').hidden;
    if ($('#listanje').hidden) return;
    for (const [id, smjer] of [['#l-prije', -1], ['#l-dalje', 1]]) {
      const n = susjedna(smjer), p = n && poId.get(n.id);
      $(id).disabled = !n;
      $(id + ' span').textContent = p ? p.naslov : '';
    }
    let broj, gdje;
    if (kontekstSeta) { broj = [kontekstSeta.indeks + 1, kontekstSeta.set.stavke.length]; gdje = kontekstSeta.set.naziv; }
    else {
      const { lista, i, popis } = redListanja();
      broj = [i + 1, lista.length];
      gdje = !popis ? 'Sve pjesme' : filter.trazi.trim() ? 'Pronađeno' : [filter.kat === '★' ? 'Omiljene' : filter.kat === '-' ? 'Ostalo' : filter.kat || 'Sve pjesme', filter.slovo].filter(Boolean).join(' · ');
    }
    $('#l-mjesto').innerHTML = `<b>${broj[0]} / ${broj[1]}</b><small>${esc(gdje)}</small>`;
  }
  function crtajScenu() {
    const p = trenutna;
    if (!p) return;
    const pomak = pomakTrenutne();
    $('#s-naslov').textContent = p.naslov;
    $('#s-info').textContent = [p.izvodjac, kontekstSeta ? `${kontekstSeta.indeks + 1}/${kontekstSeta.set.stavke.length}` : ''].filter(Boolean).join(' · ');
    $('#s-kljuc').textContent = kljucPjesme(p, pomak) + (pomak ? ' (' + predznakPomaka(pomak) + ')' : '');
    const el = $('#s-tekst');
    el.innerHTML = htmlTeksta(transponirano(p, pomak));
    staniNaScenu(el, $('#s-tekst-okvir'));
    $('#s-prije').disabled = !susjedna(-1);
    $('#s-dalje').disabled = !susjedna(1);
  }
  // Na sceni: uvijek isti font i ista veličina kao u pjesmarici, za sve pjesme. Duža pjesma se skrola.
  function staniNaScenu(el) {
    el.classList.remove('stupci');
    el.style.fontSize = post.font + 'px';
  }
  async function otvoriScenu() {
    if (!trenutna) return;
    $('#scena').hidden = false;
    crtajScenu();
    $('#s-tekst-okvir').scrollTop = 0;
    requestAnimationFrame(crtajScenu);
    try { budnost = await navigator.wakeLock.request('screen'); } catch { /* nije podržano */ }
  }
  function zatvoriScenu() {
    if ($('#scena').hidden) return;
    zaustaviSkrol();
    $('#scena').hidden = true;
    if (budnost) { budnost.release().catch(() => {}); budnost = null; }
  }
  function listaj(smjer) { // i u običnom prikazu i Na sceni
    const n = susjedna(smjer);
    if (!n) return;
    zaustaviSkrol();
    // zamijeni adresu: tipka Natrag vraća na popis, a ne kroz sve prelistane pjesme
    location.replace(n.set ? `#/set/${n.set.id}/${n.indeks}` : `#/p/${encodeURIComponent(n.id)}`);
  }

  // ---------- set liste ----------
  const noviId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function crtajSetliste() {
    pokazi('setliste');
    $('#setliste').innerHTML = `<h1>Set liste</h1>
      <div class="set-glava"><input id="sl-novi" placeholder="Nova set lista, npr. Svadba 14.6." style="font-size:16px;font-weight:600"><button id="sl-novi-gumb" class="primarni">＋ Nova set lista</button></div>
      <div class="set-kartice">${setliste.map((s) => `<div class="set-kartica" data-id="${s.id}"><b>${esc(s.naziv)}</b><span>${s.stavke.length} pjesama · ${new Date(s.datum).toLocaleDateString('hr')}</span></div>`).join('') || '<p class="set-prazno">Još nema set lista. Napravi prvu ili u pjesmi klikni „＋ U set listu“.</p>'}</div>`;
    const novi = () => {
      const n = $('#sl-novi').value.trim();
      if (!n) { $('#sl-novi').focus(); return; }
      const s = { id: noviId(), naziv: n, stavke: [], datum: Date.now() };
      setliste.unshift(s); spremiSetove();
      location.hash = '#/set/' + s.id;
    };
    $('#sl-novi-gumb').onclick = novi;
    $('#sl-novi').onkeydown = (e) => { if (e.key === 'Enter') novi(); };
    $$('.set-kartica').forEach((k) => { k.onclick = () => { location.hash = '#/set/' + k.dataset.id; }; });
  }
  function crtajSet(id) {
    const s = setliste.find((x) => x.id === id);
    if (!s) { location.hash = '#/setliste'; return; }
    pokazi('setliste');
    const stavke = s.stavke.map((st, i) => {
      const p = poId.get(st.id);
      if (!p) return `<li data-i="${i}"><span class="br">${i + 1}.</span><span style="flex:1;color:var(--grau)">(pjesma više ne postoji)</span><button class="ukloni" data-uk="${i}">✕</button></li>`;
      return `<li data-i="${i}"><span class="rucka" title="Povuci za promjenu redoslijeda">⋮⋮</span><span class="br">${i + 1}.</span><a href="#/set/${s.id}/${i}">${esc(p.naslov)} <small>${esc(p.izvodjac || '')}</small></a>
        <div class="skupina"><button data-dolje="${i}" title="Snizi">−</button><span class="sredina">${esc(kljucPjesme(p, st.pomak))}</span><button data-gore="${i}" title="Podigni">+</button></div><button class="ukloni" data-uk="${i}" title="Ukloni iz set liste">✕</button></li>`;
    }).join('');
    $('#setliste').innerHTML = `<div class="set-glava"><a href="#/setliste" title="Sve set liste" style="font-size:24px;text-decoration:none">‹</a><input id="set-ime" value="${esc(s.naziv)}" title="Klikni za promjenu imena">
      <button class="primarni" id="set-scena">🎤 Na sceni</button><button id="set-pdf">PDF</button><button id="set-word">Word</button><button id="set-obrisi" class="opasno">Obriši</button></div>
      <div class="set-glava"><input id="set-dodaj" list="sve-pjesme" placeholder="Dodaj pjesmu: počni tipkati naslov …" style="font-size:15px;font-weight:400;border-color:var(--rub);background:var(--povrsina)"><button id="set-dodaj-gumb">Dodaj</button></div>
      <datalist id="sve-pjesme">${pjesme.map((p) => `<option value="${esc(p.naslov)}">${esc(p.izvodjac || '')}</option>`).join('')}</datalist>
      <ul class="set-stavke" id="set-stavke">${stavke || '<li class="set-prazno">Prazna set lista. Dodaj pjesme ovdje ili u pjesmi gumbom „＋ U set listu“.</li>'}</ul>`;
    $('#set-ime').onchange = (e) => { s.naziv = e.target.value.trim() || s.naziv; spremiSetove(); };
    $('#set-scena').onclick = () => { if (s.stavke.length) { location.hash = `#/set/${s.id}/0`; setTimeout(otvoriScenu, 60); } };
    const stavkeIzvoza = () => s.stavke.map((st) => ({ pjesma: poId.get(st.id), pomak: st.pomak || 0 })).filter((x) => x.pjesma);
    $('#set-pdf').onclick = () => Izvoz.pdf(stavkeIzvoza(), { naslov: s.naziv, stupci: post.stupci }, s.naziv);
    $('#set-word').onclick = () => Izvoz.word(stavkeIzvoza(), { naslov: s.naziv }, s.naziv);
    $('#set-obrisi').onclick = () => {
      if (!confirm(`Obrisati set listu „${s.naziv}“?`)) return;
      setliste = setliste.filter((x) => x !== s); spremiSetove();
      location.hash = '#/setliste';
    };
    const dodaj = () => {
      const v = $('#set-dodaj').value.trim();
      if (!v) return;
      const p = pjesme.find((x) => x.naslov === v) || pjesme.find((x) => kljuc(x.naslov) === kljuc(v));
      if (!p) { poruka('Nema pjesme s tim naslovom'); return; }
      const vec = s.stavke.findIndex((x) => x.id === p.id);
      if (vec >= 0 && !confirm(`„${p.naslov}“ je već u ovoj set listi (${vec + 1}. po redu).\n\nJesi li siguran da je želiš dodati još jednom?`)) { $('#set-dodaj').value = ''; $('#set-dodaj').focus(); return; }
      s.stavke.push({ id: p.id, pomak: tonaliteti[p.id] || 0 });
      spremiSetove(); crtajSet(s.id); $('#set-dodaj').focus();
    };
    $('#set-dodaj-gumb').onclick = dodaj;
    $('#set-dodaj').onkeydown = (e) => { if (e.key === 'Enter') dodaj(); };
    $('#set-stavke').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.uk) s.stavke.splice(+b.dataset.uk, 1);
      else if (b.dataset.gore) { const st = s.stavke[+b.dataset.gore]; st.pomak = normPomak((st.pomak || 0) + 1); }
      else if (b.dataset.dolje) { const st = s.stavke[+b.dataset.dolje]; st.pomak = normPomak((st.pomak || 0) - 1); }
      else return;
      spremiSetove(); crtajSet(s.id);
    };
    // povuci i ispusti (miš i prst)
    $$('#set-stavke .rucka').forEach((r) => {
      r.onpointerdown = (e) => {
        e.preventDefault();
        const li = r.closest('li');
        const od = +li.dataset.i;
        li.classList.add('vuce');
        let na = od;
        const pomakni = (ev) => {
          const ispod = document.elementFromPoint(ev.clientX, ev.clientY);
          const cilj = ispod && ispod.closest('#set-stavke li[data-i]');
          if (cilj) na = +cilj.dataset.i;
        };
        const pusti = () => {
          document.removeEventListener('pointermove', pomakni);
          document.removeEventListener('pointerup', pusti);
          if (na !== od) { const [x] = s.stavke.splice(od, 1); s.stavke.splice(na, 0, x); spremiSetove(); }
          crtajSet(s.id);
        };
        document.addEventListener('pointermove', pomakni);
        document.addEventListener('pointerup', pusti);
      };
    });
  }
  // gumb pokraj zvjezdice: istaknut kad je otvorena pjesma već u nekoj set listi
  function oznaciUSetu() {
    const u = trenutna ? setliste.filter((s) => s.stavke.some((x) => x.id === trenutna.id)).map((s) => s.naziv) : [];
    $('#p-set').classList.toggle('u-setu', u.length > 0);
    $('#p-set').title = u.length ? 'U set listi: ' + u.join(', ') : 'Stavi pjesmu u set listu';
  }
  function dijalogSet() {
    if (!trenutna) return;
    const p = trenutna;
    const pomak = pomakTrenutne();
    const crtaj = () => {
      $('#set-izbor').innerHTML = setliste.map((s) => {
        const ima = s.stavke.some((x) => x.id === p.id);
        return `<li><span>${esc(s.naziv)} <small style="color:var(--tekst2)">(${s.stavke.length})</small></span><button type="button" data-id="${s.id}" class="${ima ? 'dodano' : ''}">${ima ? '✓ dodano' : '＋ dodaj'}</button></li>`;
      }).join('') || '<li class="sitno">Još nema set lista – upiši ime nove.</li>';
      oznaciUSetu();
    };
    crtaj();
    $('#set-izbor').onclick = (e) => {
      const b = e.target.closest('button[data-id]');
      if (!b) return;
      const s = setliste.find((x) => x.id === b.dataset.id);
      const i = s.stavke.findIndex((x) => x.id === p.id);
      if (i >= 0) s.stavke.splice(i, 1); else s.stavke.push({ id: p.id, pomak });
      spremiSetove(); crtaj();
    };
    $('#set-novi-gumb').onclick = () => {
      const n = $('#set-novi').value.trim();
      if (!n) { $('#set-novi').focus(); return; }
      setliste.unshift({ id: noviId(), naziv: n, stavke: [{ id: p.id, pomak }], datum: Date.now() });
      $('#set-novi').value = '';
      spremiSetove(); crtaj();
    };
    $('#d-set').showModal();
  }

  // ---------- uređivanje ----------
  let uredjuje = null;
  const jeChordPro = (t) => /\[[A-H][^\]\s]{0,8}\]/.test(t);
  function dijalogUredi(p) {
    uredjuje = p || null;
    const f = $('#f-uredi');
    $('#u-naslov-dijaloga').textContent = p ? 'Uredi pjesmu' : 'Nova pjesma';
    f.naslov.value = p ? p.naslov : '';
    f.izvodjac.value = p ? p.izvodjac || '' : '';
    f.kategorije.value = p ? (p.kategorije || []).join(', ') : (filter.kat.length > 1 ? filter.kat : '');
    f.tekst.value = p ? p.tekst : '';
    $('#u-obrisi').hidden = !p;
    pregledUredi();
    $('#d-uredi').showModal();
  }
  function pregledUredi() {
    let t = $('#f-uredi').tekst.value;
    if (jeChordPro(t)) t = Akordi.izChordPro(t).tekst;
    const o = oblikuj(Akordi.normaliziraj(t));
    const tr = Akordi.transponiraj(Akordi.analiziraj(o.cist), 0, opcijeAkorda());
    tr.oblik = o.oblik;
    $('#u-pregled').innerHTML = htmlTeksta(tr);
  }
  async function spremiUredjeno() {
    const f = $('#f-uredi');
    let tekst = f.tekst.value;
    if (jeChordPro(tekst)) tekst = Akordi.izChordPro(tekst).tekst;
    const p = {
      ...(uredjuje || {}),
      id: uredjuje ? uredjuje.id : jedinstveniId(f.naslov.value),
      naslov: f.naslov.value.trim(), izvodjac: f.izvodjac.value.trim(),
      kategorije: f.kategorije.value.split(',').map((x) => x.trim()).filter(Boolean),
      tekst: Akordi.normaliziraj(tekst), promijenjeno: Date.now(),
    };
    delete p._k; delete p._kt; delete p.mojaPromjena;
    await Baza.spremi(p);
    await ponovnoUcitaj();
    poruka('Spremljeno');
    const cilj = '#/p/' + encodeURIComponent(p.id);
    if (location.hash === cilj) otvoriPjesmu(p.id); else location.hash = cilj;
  }
  function jedinstveniId(naslov) {
    const b = slug(naslov);
    let id = b, n = 2;
    while (poId.has(id)) id = b + '-' + n++;
    return id;
  }

  // ---------- uvoz ----------
  let kandidati = [];
  function crtajKandidate() {
    const el = $('#uvoz-pregled');
    if (!kandidati.length) { el.innerHTML = ''; $('#uvoz-spremi').disabled = true; return; }
    el.innerHTML = `<table><tr><th></th><th>Naslov</th><th>Izvođač</th><th>Sadržaj</th><th>Ako već postoji</th></tr>${kandidati.map((k, i) => {
      if (k.greska) return `<tr><td></td><td colspan="4" class="upoz">⚠ ${esc(k.greska)}</td></tr>`;
      if (k.kopija || k.paket) return `<tr><td><input type="checkbox" data-i="${i}" ${k.odabrano ? 'checked' : ''}></td><td colspan="4"><b>${esc(k.naslov)}</b>${k.paket ? ' <span class="sitno">– postojeće pjesme s istim imenom se zamijene</span>' : ''}</td></tr>`;
      const postoji = pjesme.find((p) => kljuc(p.naslov) === kljuc(k.naslov));
      const lin = Akordi.analiziraj(k.tekst);
      return `<tr><td><input type="checkbox" data-i="${i}" ${k.odabrano ? 'checked' : ''}></td>
        <td><input data-i="${i}" data-polje="naslov" value="${esc(k.naslov)}"></td>
        <td><input data-i="${i}" data-polje="izvodjac" value="${esc(k.izvodjac || '')}"></td>
        <td class="sitno">${lin.filter((l) => l.vrsta === 'tekst').length} stihova, ${lin.filter((l) => l.vrsta === 'akordi').length} redova akorda</td>
        <td>${postoji ? `<select data-i="${i}" data-polje="nacin"><option value="nova">Dodaj kao novu</option><option value="zamijeni" ${k.nacin === 'zamijeni' ? 'selected' : ''}>Zamijeni postojeću</option></select>` : '<span class="sitno">nova</span>'}</td></tr>`;
    }).join('')}</table>`;
    $('#uvoz-spremi').disabled = !kandidati.some((k) => k.odabrano);
  }
  async function dodajDatoteke(files) {
    for (const f of files) {
      try { for (const k of await Uvoz.izDatoteke(f)) kandidati.push({ ...k, odabrano: true, nacin: 'nova' }); }
      catch (e) { kandidati.push({ greska: e.message || String(e) }); }
    }
    crtajKandidate();
  }
  async function spremiUvoz() {
    const kat = $('#uvoz-kat').value.trim();
    let n = 0;
    for (const k of kandidati) {
      if (!k.odabrano || k.greska) continue;
      if (k.paket) {
        poruka('Učitavam paket …');
        k.kopija = k.paket;
      }
      if (k.kopija) {
        await Baza.vratiKopiju(k.kopija);
        omiljene = new Set(LS.uzmi('omiljene', []));
        tonaliteti = LS.uzmi('tonaliteti', {});
        setliste = LS.uzmi('setliste', []);
        n += (k.kopija.pjesme || []).length;
        continue;
      }
      const postoji = pjesme.find((p) => kljuc(p.naslov) === kljuc(k.naslov));
      const zamijeni = k.nacin === 'zamijeni' && postoji;
      const id = zamijeni ? postoji.id : jedinstveniId(k.naslov);
      const p = {
        ...(zamijeni ? postoji : {}), id, naslov: k.naslov,
        izvodjac: k.izvodjac || (zamijeni ? postoji.izvodjac : ''),
        kategorije: kat ? [kat] : ((k.kategorije && k.kategorije.length) ? k.kategorije : (zamijeni ? postoji.kategorije : [])),
        tekst: k.tekst, uvezeno: Date.now(),
      };
      delete p._k; delete p._kt; delete p.mojaPromjena;
      await Baza.spremi(p);
      poId.set(id, p);
      n++;
    }
    await ponovnoUcitaj();
    if (!$('#pocetna').hidden) crtajPocetnu();
    kandidati = [];
    crtajKandidate();
    $('#d-uvoz').close();
    poruka(`Uvezeno: ${n}`);
  }

  // ---------- poruka ----------
  let porukaT = null;
  function poruka(t) {
    const el = $('#poruka');
    el.textContent = t;
    el.hidden = false;
    clearTimeout(porukaT);
    porukaT = setTimeout(() => { el.hidden = true; }, 2600);
  }

  // ---------- izvoz popisa ----------
  function izvozPopisa(stavke, ime) {
    if (!stavke.length) { poruka('Nema pjesama za izvoz'); return; }
    const d = document.createElement('dialog');
    d.className = 'dijalog';
    d.innerHTML = `<form method="dialog" class="dijalog-sadrzaj"><h2>Izvoz: ${esc(ime)}</h2><p class="sitno">${stavke.length} pjesama, svaka na svojoj stranici, u odabranim tonalitetima.</p>
      <div class="dva"><button value="pdf" class="primarni">PDF</button><button value="word" class="primarni">Word (.docx)</button></div><div class="dijalog-gumbi"><span class="razmak"></span><button value="">Odustani</button></div></form>`;
    document.body.appendChild(d);
    d.onclose = () => {
      const v = d.returnValue;
      d.remove();
      const lista = stavke.map((p) => ({ pjesma: p, pomak: tonaliteti[p.id] || 0 }));
      if (v === 'pdf') Izvoz.pdf(lista, { stupci: post.stupci }, ime);
      if (v === 'word') Izvoz.word(lista, {}, ime);
    };
    d.showModal();
  }

  // ---------- paket (.zip): sve pjesme + set liste + omiljene + tonaliteti za drugi uređaj ----------
  async function izvozPaketa() {
    const gumb = $('#p-paket');
    gumb.disabled = true;
    const stari = gumb.textContent;
    try {
      gumb.textContent = 'Pripremam …';
      const lista = pjesme.map((p) => { const o = { ...p }; delete o._k; delete o._kt; delete o.mojaPromjena; return o; });
      const datoteke = [{ ime: 'pjesmarica.json', sazmi: true, sadrzaj: JSON.stringify({
        vrsta: 'pjesmarica-paket', verzija: 1, datum: new Date().toISOString(), aplikacija: self.PJESMARICA_VERZIJA,
        pjesme: lista, setliste, omiljene: [...omiljene], tonaliteti,
      }) }];
      gumb.textContent = 'Pakiram …';
      const blob = await Izvoz.zipPaket(datoteke);
      Izvoz.preuzmi(blob, 'Pjesmarica-paket-' + new Date().toISOString().slice(0, 10) + '.zip');
      poruka(`Paket spremljen: ${lista.length} pjesama, ${(blob.size / 1048576).toFixed(1)} MB`);
    } catch (e) {
      poruka('Greška pri izradi paketa: ' + (e.message || e));
    } finally {
      gumb.disabled = false;
      gumb.textContent = stari;
    }
  }

  // ---------- usmjeravanje (#/p/id, #/setliste, #/set/id, #/set/id/redni) ----------
  function ruta() {
    const h = location.hash.replace(/^#\/?/, '');
    const d = h.split('/').map((x) => decodeURIComponent(x));
    if (d[0] === 'p' && d[1]) {
      otvoriPjesmu(d.slice(1).join('/'));
      if (!$('#scena').hidden) { crtajScenu(); $('#s-tekst-okvir').scrollTop = 0; }
      return;
    }
    if (d[0] === 'set' && d[1]) {
      const s = setliste.find((x) => x.id === d[1]);
      if (s && d[2] !== undefined && s.stavke[+d[2]]) {
        otvoriPjesmu(s.stavke[+d[2]].id, s, +d[2]);
        if (!$('#scena').hidden) { crtajScenu(); $('#s-tekst-okvir').scrollTop = 0; }
        return;
      }
      zatvoriScenu();
      crtajSet(d[1]);
      return;
    }
    zatvoriScenu();
    if (d[0] === 'setliste') { crtajSetliste(); return; }
    pokazi(d[0] === 'popis' ? 'popis' : 'pocetna');
    crtajPocetnu();
    if (d[0] !== 'popis') for (const el of [$('#pjesma-okvir'), $('#tijelo')]) el.scrollTop = 0;
  }

  async function ponovnoUcitaj() {
    pjesme = (await Baza.ucitaj()).sort((a, b) => a.naslov.localeCompare(b.naslov, 'hr'));
    poId = new Map(pjesme.map((p) => [p.id, p]));
    analize.clear();
    crtajFiltere();
    crtajListu();
  }

  function primijeniTemu() { document.documentElement.dataset.tema = post.tema; }

  // ---------- događaji ----------
  function vezi() {
    let tt = null;
    $('#trazi').addEventListener('input', (e) => {
      filter.trazi = e.target.value;
      prijedlogIndeks = -1;
      if (filter.trazi.trim() && filter.slovo) { filter.slovo = ''; crtajSlova(); }
      if (mobitel() && document.body.classList.contains('otvoreno') && !$('#pocetna').hidden) location.hash = '#/popis'; // rezultati su u popisu
      clearTimeout(tt);
      tt = setTimeout(crtajListu, rezultati.length > 300 ? 60 : 0);
    });
    $('#trazi').addEventListener('focus', crtajPrijedloge);
    $('#trazi').addEventListener('blur', () => setTimeout(() => { $('#prijedlozi').hidden = true; $('#trazi').setAttribute('aria-expanded', 'false'); }, 150));
    $('#prijedlozi').addEventListener('mousedown', (e) => e.preventDefault()); // da klik ne zatvori popis prije otvaranja
    $('#prijedlozi').addEventListener('click', (e) => { if (e.target.closest('a')) { $('#prijedlozi').hidden = true; $('#trazi').blur(); } });
    $('#trazi').addEventListener('keydown', (e) => {
      const n = ponuda.length;
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); prijedlogIndeks = (prijedlogIndeks + 1) % n; crtajPrijedloge(); }
      else if (e.key === 'ArrowUp' && n) { e.preventDefault(); prijedlogIndeks = prijedlogIndeks <= 0 ? n - 1 : prijedlogIndeks - 1; crtajPrijedloge(); }
      else if (e.key === 'Escape') { if (!$('#prijedlozi').hidden) $('#prijedlozi').hidden = true; else { e.target.value = ''; filter.trazi = ''; crtajListu(); } }
      else if (e.key === 'Enter') {
        clearTimeout(tt); crtajListu(); // i kad se Enter pritisne prije nego popis stigne
        const r = ponuda[Math.max(0, prijedlogIndeks)];
        if (r) { location.hash = '#/p/' + encodeURIComponent(r.p.id); $('#prijedlozi').hidden = true; e.target.blur(); }
      }
    });
    document.addEventListener('keydown', (e) => { // "/" ili Ctrl+K skače u tražilicu
      if ((e.key === '/' && !e.target.closest('input, textarea')) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); $('#trazi').focus(); $('#trazi').select(); }
    });
    // izgled teksta
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-izgled] button, button[data-izgled]');
      if (!b) return;
      const grupa = b.dataset.izgled || b.closest('[data-izgled]').dataset.izgled;
      if (grupa === 'reset') post.izgled = { ...IZGLED_ZADANO };
      else if (grupa === 'debeliTekst' || grupa === 'debeliAkordi') post.izgled[grupa] = !post.izgled[grupa];
      else post.izgled[grupa] = b.dataset.v;
      spremiPost(); primijeniIzgled();
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', primijeniIzgled);
    // alatna traka uređivača: **podebljano**, __kurziv__, ==istaknuto==
    const ta = $('#f-uredi').tekst;
    const oblikujOdabir = (oz) => {
      const a = ta.selectionStart, b = ta.selectionEnd, v = ta.value;
      ta.focus();
      if (oz === 'x') {
        const dio = v.slice(a, b).replace(/\*\*|__|==/g, '');
        ta.setRangeText(dio, a, b, 'select');
      } else if (a === b) {
        ta.setRangeText(oz + oz, a, b, 'end'); ta.setSelectionRange(a + oz.length, a + oz.length);
      } else {
        // oznake samo oko teksta u retku (ne preko više redova odjednom)
        const dio = v.slice(a, b).split('\n').map((r) => { const m = /^(\s*)(.*?)(\s*)$/.exec(r); return m[2] ? m[1] + oz + m[2] + oz + m[3] : r; }).join('\n');
        ta.setRangeText(dio, a, b, 'select');
      }
      ta.dispatchEvent(new Event('input'));
    };
    $('#u-alati').addEventListener('click', (e) => { const b = e.target.closest('button[data-oblik]'); if (b) oblikujOdabir(b.dataset.oblik); });
    ta.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); oblikujOdabir('**'); } else if (k === 'i') { e.preventDefault(); oblikujOdabir('__'); }
    });
    $('#slova').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      odaberi({ slovo: filter.slovo === b.dataset.s ? '' : b.dataset.s });
    };
    $('#filteri').onclick = (e) => { const b = e.target.closest('button'); if (b) odaberiKategoriju(b.dataset.k); };
    $('#g-makni-filter').onclick = () => odaberi({ slovo: '' });
    $('#pocetna-plocice').onclick = (e) => {
      const b = e.target.closest('button[data-akcija]');
      if (!b) return;
      const a = b.dataset.akcija;
      if (a.startsWith('kat:')) odaberiKategoriju(a.slice(4));
      else if (a === 'setliste') location.hash = '#/setliste';
      else if (a === 'paket') { $('#g-postavke').click(); $('#p-paket').scrollIntoView({ block: 'center' }); $('#p-paket').focus(); }
      else $({ nasumicna: '#g-nasumicna', nova: '#g-nova', uvoz: '#g-uvoz', izvoz: '#g-izvoz-popisa', postavke: '#g-postavke' }[a]).click();
    };
    // kontrole
    $('#k-gore').onclick = () => postaviPomak(pomakTrenutne() + 1);
    $('#k-dolje').onclick = () => postaviPomak(pomakTrenutne() - 1);
    $('#k-pomak').onclick = () => postaviPomak(0);
    $('#k-notacija').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; post.notacija = b.dataset.v; spremiPost(); crtajPjesmu(); };
    $('#k-predznak').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; post.predznak = b.dataset.v; spremiPost(); crtajPjesmu(); };
    $('#k-manji').onclick = () => { post.font = Math.max(10, post.font - 1); spremiPost(); crtajPjesmu(); };
    $('#k-veci').onclick = () => { post.font = Math.min(40, post.font + 1); spremiPost(); crtajPjesmu(); };
    $('#k-stupci').onclick = () => { post.stupci = !post.stupci; spremiPost(); crtajPjesmu(); };
    $('#k-sirina').onchange = (e) => { post.sirina = e.target.checked; spremiPost(); crtajPjesmu(); };
    $('#k-skrol').onclick = prebaciSkrol;
    $('#k-sporije').onclick = () => { post.brzina = Math.max(1, post.brzina - 1); spremiPost(); $('#k-brzina').textContent = post.brzina; };
    $('#k-brze').onclick = () => { post.brzina = Math.min(12, post.brzina + 1); spremiPost(); $('#k-brzina').textContent = post.brzina; };
    $('#k-scena').onclick = otvoriScenu;
    // fokus i njegova traka s alatima (gumbi samo „stisnu“ prave kontrole)
    $('#p-fokus').onclick = () => prebaciFokus();
    $('#g-fokus-van').onclick = () => prebaciFokus(false);
    $('#g-alati').onclick = () => { post.alati = !post.alati; spremiPost(); primijeniFokus(); };
    $('#fokus-alati').onclick = (e) => { const b = e.target.closest('[data-za]'); if (!b) return; $('#' + b.dataset.za).click(); sinkAlati(); };
    $('#f-sirina').onchange = (e) => { post.sirina = e.target.checked; spremiPost(); crtajPjesmu(); };
    $('#k-set').onclick = $('#p-set').onclick = dijalogSet;
    const stavkaTrenutne = () => [{ pjesma: trenutna, pomak: pomakTrenutne() }];
    $('#k-pdf').onclick = () => Izvoz.pdf(stavkaTrenutne(), { stupci: post.stupci }, trenutna.naslov);
    $('#k-ispis').onclick = () => Izvoz.pdf(stavkaTrenutne(), { stupci: post.stupci }, trenutna.naslov);
    $('#k-word').onclick = () => Izvoz.word(stavkaTrenutne(), {}, trenutna.naslov);
    $('#p-fav').onclick = () => {
      if (omiljene.has(trenutna.id)) omiljene.delete(trenutna.id); else omiljene.add(trenutna.id);
      LS.stavi('omiljene', [...omiljene]);
      crtajPjesmu(); crtajFiltere(); crtajListu();
    };
    $('#p-uredi').onclick = () => dijalogUredi(trenutna);
    $('#g-nova').onclick = () => dijalogUredi(null);
    // na sceni
    $('#s-zatvori').onclick = zatvoriScenu;
    $('#s-prije').onclick = $('#l-prije').onclick = () => listaj(-1);
    $('#s-dalje').onclick = $('#l-dalje').onclick = () => listaj(1);
    $('#s-gore').onclick = () => postaviPomak(pomakTrenutne() + 1);
    $('#s-dolje').onclick = () => postaviPomak(pomakTrenutne() - 1);
    // A− / A+ na sceni mijenja istu veličinu kao u pjesmarici – sve pjesme ostaju jednake
    $('#s-manji').onclick = () => { post.font = Math.max(10, post.font - 1); spremiPost(); crtajPjesmu(); crtajScenu(); };
    $('#s-veci').onclick = () => { post.font = Math.min(40, post.font + 1); spremiPost(); crtajPjesmu(); crtajScenu(); };
    $('#g-nasumicna').onclick = () => { if (!pjesme.length) return; const p = pjesme[Math.floor(Math.random() * pjesme.length)]; location.hash = '#/p/' + encodeURIComponent(p.id); };
    $('#s-skrol').onclick = prebaciSkrol;
    let dodir = null;
    // povlačenje lijevo/desno lista pjesme; ako je stih širi od ekrana, kratki potez pomiče tekst, a dugi (preko ruba) lista
    for (const [okvir, skroler] of [['#scena', '#s-tekst-okvir'], ['.pjesma-okvir', '#p-tekst-okvir']]) {
      $(okvir).addEventListener('touchstart', (e) => {
        if (e.touches.length > 1 || e.target.closest('input, textarea, select')) { dodir = null; return; } // dva prsta = zumiranje
        if (okvir !== '#scena' && $('#pjesma').hidden) { dodir = null; return; } // početna, set liste
        const sk = $(skroler), uTekstu = sk.contains(e.target), kraj = sk.scrollWidth - sk.clientWidth;
        dodir = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dalje: uTekstu ? kraj - sk.scrollLeft : 0, natrag: uTekstu ? sk.scrollLeft : 0 };
      }, { passive: true });
      // vodoravni potez preuzima aplikacija; inače preglednik uz listanje napravi i svoje „Natrag“ i zatvori Na sceni
      $(okvir).addEventListener('touchmove', (e) => {
        if (!dodir || e.touches.length > 1) { dodir = null; return; }
        const dx = e.touches[0].clientX - dodir.x, dy = e.touches[0].clientY - dodir.y;
        if (Math.abs(dx) > Math.abs(dy) && (dx < 0 ? dodir.dalje : dodir.natrag) <= 2 && e.cancelable) e.preventDefault();
      }, { passive: false });
      $(okvir).addEventListener('touchcancel', () => { dodir = null; });
      $(okvir).addEventListener('touchend', (e) => {
        if (!dodir) return;
        const d = dodir; dodir = null;
        const dx = e.changedTouches[0].clientX - d.x, dy = e.changedTouches[0].clientY - d.y;
        if (Date.now() - d.t > 2500 || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        const ostatak = dx < 0 ? d.dalje : d.natrag; // koliko se teksta još moglo pomaknuti
        if (ostatak <= 2 || Math.abs(dx) >= ostatak + 120) listaj(dx < 0 ? 1 : -1);
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.target.closest('input, textarea, select, dialog')) return;
      const scena = !$('#scena').hidden;
      if (!trenutna) return;
      if (e.key === ' ') { e.preventDefault(); prebaciSkrol(); }
      else if (scena && e.key === 'Escape') zatvoriScenu();
      else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.altKey && !e.ctrlKey && !e.metaKey && (scena || !$('#pjesma').hidden)) { e.preventDefault(); listaj(e.key === 'ArrowRight' ? 1 : -1); }
      else if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault();
        const el = skrolKontejner();
        el.scrollBy({ top: (e.key === 'PageDown' ? 1 : -1) * el.clientHeight * 0.8, behavior: 'smooth' });
      }
      else if (!scena && (e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey && !$('#pjesma').hidden) prebaciFokus();
      else if (!scena && (e.key === '+' || e.key === '=')) postaviPomak(pomakTrenutne() + 1);
      else if (!scena && e.key === '-') postaviPomak(pomakTrenutne() - 1);
    });
    document.addEventListener('fullscreenchange', () => { /* Esc u cijelom ekranu samo izlazi iz cijelog ekrana */ });
    document.addEventListener('visibilitychange', async () => {
      if (!$('#scena').hidden && document.visibilityState === 'visible') { try { budnost = await navigator.wakeLock.request('screen'); } catch { /* */ } }
    });
    let rt = null;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (trenutna) { crtajPjesmu(); if (!$('#scena').hidden) crtajScenu(); } }, 150); });
    window.addEventListener('hashchange', ruta);
    // uređivanje
    $('#f-uredi').tekst.addEventListener('input', pregledUredi);
    $('#d-uredi').addEventListener('close', () => { if ($('#d-uredi').returnValue === 'spremi') spremiUredjeno(); });
    $('#u-obrisi').onclick = async () => {
      if (!uredjuje || !confirm(`Obrisati pjesmu „${uredjuje.naslov}“ iz pjesmarice?`)) return;
      await Baza.spremi({ id: uredjuje.id, obrisana: true });
      $('#d-uredi').close();
      await ponovnoUcitaj();
      location.hash = '#/';
      poruka('Pjesma obrisana');
    };
    // uvoz
    $('#g-uvoz').onclick = () => { kandidati = []; crtajKandidate(); $('#d-uvoz').showModal(); };
    $('#uvoz-zatvori').onclick = () => $('#d-uvoz').close();
    $$('#d-uvoz .kartice-tabovi button').forEach((b) => {
      b.onclick = () => {
        $$('#d-uvoz .kartice-tabovi button').forEach((x) => x.classList.toggle('aktivno', x === b));
        $$('#d-uvoz [data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== b.dataset.tab; });
      };
    });
    $('#uvoz-datoteke').onchange = (e) => { dodajDatoteke([...e.target.files]); e.target.value = ''; };
    const isp = $('#ispust');
    isp.ondragover = (e) => { e.preventDefault(); isp.classList.add('iznad'); };
    isp.ondragleave = () => isp.classList.remove('iznad');
    isp.ondrop = (e) => { e.preventDefault(); isp.classList.remove('iznad'); dodajDatoteke([...e.dataTransfer.files]); };
    $('#uvoz-tekst-gumb').onclick = () => {
      const t = $('#uvoz-tekst').value;
      if (!t.trim()) return;
      // više pjesama odvojenih redom "---"
      for (const dio of t.split(/\n\s*-{3,}\s*\n/)) if (dio.trim()) kandidati.push({ ...Uvoz.izTeksta(dio, ''), odabrano: true, nacin: 'nova' });
      $('#uvoz-tekst').value = '';
      crtajKandidate();
    };
    $('#uvoz-pregled').addEventListener('input', (e) => {
      const i = e.target.dataset.i;
      if (i === undefined) return;
      if (e.target.type === 'checkbox') kandidati[i].odabrano = e.target.checked;
      else kandidati[i][e.target.dataset.polje] = e.target.value;
      $('#uvoz-spremi').disabled = !kandidati.some((k) => k.odabrano);
    });
    $('#uvoz-spremi').onclick = spremiUvoz;
    // postavke
    $('#g-postavke').onclick = () => {
      $$('#p-tema button').forEach((b) => b.classList.toggle('aktivno', b.dataset.v === post.tema));
      $$('#p-notacija button').forEach((b) => b.classList.toggle('aktivno', b.dataset.v === post.notacija));
      $('#p-info').textContent = `Verzija ${self.PJESMARICA_VERZIJA} · ${pjesme.length} pjesama · popis pjesama od ${Baza.osnovnaVerzija}`;
      $('#d-postavke').showModal();
    };
    $('#p-tema').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; post.tema = b.dataset.v; spremiPost(); primijeniTemu(); primijeniIzgled(); $$('#p-tema button').forEach((x) => x.classList.toggle('aktivno', x === b)); };
    $('#p-notacija').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; post.notacija = b.dataset.v; spremiPost(); $$('#p-notacija button').forEach((x) => x.classList.toggle('aktivno', x === b)); if (trenutna) crtajPjesmu(); };
    $('#p-kopija-izvoz').onclick = async () => Izvoz.preuzmi(new Blob([JSON.stringify(await Baza.kopija(), null, 1)], { type: 'application/json' }), 'Pjesmarica-kopija-' + new Date().toISOString().slice(0, 10) + '.json');
    $('#p-paket').onclick = () => izvozPaketa();
    $('#p-kopija-uvoz').onclick = () => { $('#d-postavke').close(); $('#g-uvoz').click(); };
    $('#p-sve-pdf').onclick = () => { $('#d-postavke').close(); izvozPopisa(pjesme, 'Pjesmarica'); };
    $('#p-sve-word').onclick = () => { $('#d-postavke').close(); izvozPopisa(pjesme, 'Pjesmarica'); };
    $('#g-izvoz-popisa').onclick = () => izvozPopisa(prikazane, filter.kat.length > 1 ? 'Pjesmarica – ' + filter.kat : 'Pjesmarica');
  }

  async function start() {
    $('#verzija').textContent = 'v' + self.PJESMARICA_VERZIJA;
    primijeniTemu();
    crtajSlova();
    vezi();
    primijeniIzgled();
    await ponovnoUcitaj();
    ruta();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
      let bilo = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (bilo) location.reload(); bilo = true; });
    }
  }
  document.addEventListener('DOMContentLoaded', start);

  return { transponirano, kljucPjesme, infoRed, htmlTeksta, kljuc, segmenti, cistTekst };
})();
