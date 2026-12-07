/* Pjesmarica – akordi: prepoznavanje, transpozicija, notacija (HR: H/B, EN: B/Bb).
   Radi u pregledniku (window.Akordi) i u Nodeu (require). */
(function (root) {
  'use strict';

  // Ton: slovo + predznak (#, b, ♯, ♭, njemački -is/-es/-s)
  const TON = '(?:[CDFGAH]is|[CDGAH]es|[AE]s|[A-H](?:#|b|♯|♭)?)';
  // Vrsta akorda (m, maj7, sus4, dim, aug, add9, 7, 9, 11, 13, ...)
  const VRSTA = '(?:maj|Maj|min|mol|dur|mi|ma|m|M|dim|aug|sus|add|\\+|°|ø|o)?(?:\\d{1,2})?(?:(?:maj|sus|add|dim|aug|b|#|\\+|-|no)\\d{1,2})*(?:\\((?:[#b+\\-]?\\d{1,2},?)+\\))?';
  const AKORD_RE = new RegExp('^(' + TON + ')(' + VRSTA + ')(?:/(' + TON + '))?$');
  const PREFIKS_RE = new RegExp('^(' + TON + ')(' + VRSTA + ')(?:/(' + TON + '))?');

  // Riječi i znakovi koji smiju stajati u liniji s akordima
  const OZNAKE = /^(uvod|intro|ref|refren|r|pripjev|solo|kraj|outro|završetak|zavrsetak|međuigra|medjuigra|meduigra|instr|instrumental|bridge|coda|kitica|strofa|interludij|predigra|x|end|fine|tutti|riff|i|ii|iii|iv|v)$/i;
  const NEUTRALNO = /^(?:[|/\\\-–—_.:,;%*()[\]{}~=>+]+|\d+x|x\d+|\(?\d+x\)?|\d+\.?|\(\d+\)|\d+:\d+)$/i;

  const SLOVO = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, H: 11, B: 10 };

  function visina(ton, notacija) {
    const s = ton[0];
    let v;
    const ostatak = ton.slice(1);
    if (s === 'B') {
      // HR: B = Bb (10). EN: B = H (11). "Bb"/"B♭" je uvijek 10.
      if (ostatak === 'b' || ostatak === '♭' || ostatak === 'es') return 10;
      v = notacija === 'en' ? 11 : 10;
    } else v = SLOVO[s];
    if (ostatak === '#' || ostatak === '♯' || ostatak === 'is') v += 1;
    else if (ostatak === 'b' || ostatak === '♭' || ostatak === 'es' || ostatak === 's') v -= 1;
    return (v + 12) % 12;
  }

  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', null, null];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', null, null];

  function imeTona(v, opcije) {
    v = ((v % 12) + 12) % 12;
    const hr = opcije.notacija !== 'en';
    const b = opcije.predznak === 'b';
    if (v === 11) return hr ? 'H' : 'B';
    if (v === 10) return hr ? 'B' : (b ? 'Bb' : 'A#');
    return (b ? FLAT : SHARP)[v];
  }

  function razlozi(tok) {
    const m = AKORD_RE.exec(tok);
    if (!m) return null;
    return { ton: m[1], vrsta: m[2] || '', bas: m[3] || null };
  }

  /** Rastavi token na akorde (i spojene kao "D#D7" ili "A-E"). Vraća niz ili null. */
  function akordiUTokenu(tok) {
    let t = tok;
    // zagrade oko akorda: (A) [A]
    const zag = /^([([{]?)(.*?)([)\]}]?)$/.exec(t);
    const pred = zag[1], jezgra = zag[2], iza = zag[3];
    if (!jezgra) return null;
    const cijeli = razlozi(jezgra);
    if (cijeli) return [{ pomak: pred.length, tekst: jezgra, ...cijeli }];
    // spojeni akordi
    const out = [];
    let i = 0;
    while (i < jezgra.length) {
      const c = jezgra[i];
      if (c === '-' || c === '–' || c === '/' || c === '|' || c === ',') { i++; continue; }
      const ostatak = jezgra.slice(i);
      // pokušaj najduži prefiks koji je cijeli akord
      let nasao = null;
      for (let k = ostatak.length; k > 0; k--) {
        const r = razlozi(ostatak.slice(0, k));
        if (r) { nasao = { duljina: k, r }; break; }
      }
      if (!nasao) return null;
      out.push({ pomak: pred.length + i, tekst: ostatak.slice(0, nasao.duljina), ...nasao.r });
      i += nasao.duljina;
    }
    void iza;
    return out.length ? out : null;
  }

  /** Analiziraj jednu liniju. Vraća {vrsta:'akordi'|'tekst'|'prazno', akordi:[{stupac, tekst, ton, vrsta, bas}]} */
  function analizirajLiniju(linija) {
    if (!linija.trim()) return { vrsta: 'prazno', akordi: [] };
    const tokeni = [];
    const re = /[^\s,]+/g;
    let m;
    while ((m = re.exec(linija))) tokeni.push({ t: m[0], i: m.index });
    let brAkorda = 0, brOstalo = 0, brOznaka = 0;
    const akordi = [];
    for (const { t, i } of tokeni) {
      const cisti = t.replace(/[:.]+$/, '');
      const a = akordiUTokenu(t) || (cisti !== t ? akordiUTokenu(cisti) : null);
      if (a) {
        brAkorda++;
        for (const x of a) akordi.push({ stupac: i + x.pomak, tekst: x.tekst, ton: x.ton, vrsta: x.vrsta, bas: x.bas });
      } else if (NEUTRALNO.test(t)) {
        // ništa
      } else if (OZNAKE.test(cisti.replace(/[^\p{L}]/gu, ''))) {
        brOznaka++;
      } else brOstalo++;
    }
    if (brAkorda === 0 || brOstalo > 0) {
      // stari zapis: mala slova = molski akordi ("G e a D", "e  H7  e")
      const mali = maliAkordi(tokeni);
      if (mali) return { vrsta: 'akordi', akordi: mali };
    }
    if (brAkorda === 0) return { vrsta: 'tekst', akordi: [] };
    // Jednoslovni hrvatski veznici (A, E?) – linija mora biti pretežno akordi
    if (brOstalo === 0) return { vrsta: 'akordi', akordi };
    if (brAkorda >= 2 && brAkorda >= brOstalo * 3) return { vrsta: 'akordi', akordi };
    return { vrsta: 'tekst', akordi: [] };
  }

  const MALI_RE = /^([a-h](?:is|es)?|as|es)(7|6|9|sus4|maj7)?$/;
  function maliAkordi(tokeni) {
    const out = [];
    let mali = 0;
    for (const { t, i } of tokeni) {
      const m = MALI_RE.exec(t);
      if (m) { mali++; out.push({ stupac: i, tekst: t, ton: m[1].charAt(0).toUpperCase() + m[1].slice(1), vrsta: 'm' + (m[2] || ''), bas: null, mali: true }); continue; }
      const a = akordiUTokenu(t);
      if (a) { for (const x of a) out.push({ stupac: i + x.pomak, tekst: x.tekst, ton: x.ton, vrsta: x.vrsta, bas: x.bas }); continue; }
      if (NEUTRALNO.test(t)) continue;
      return null;
    }
    if (!mali || (out.length < 2 && tokeni.length > 1)) return null;
    return out;
  }

  function analiziraj(tekst) {
    return tekst.split('\n').map((l) => ({ linija: l, ...analizirajLiniju(l) }));
  }

  /** Notacija pjesme: ako ima H → hr; ako ima Bb/A# a nema H → en; inače hr. */
  function notacijaPjesme(linije) {
    let imaH = false, imaBb = false;
    for (const l of linije) for (const a of l.akordi) {
      if (a.ton[0] === 'H') imaH = true;
      if (a.ton === 'Bb' || a.ton === 'B♭') imaBb = true;
    }
    if (imaH) return 'hr';
    if (imaBb) return 'en';
    return 'hr';
  }

  function prviAkord(linije) {
    // prvi akord iznad stiha (uvod zna početi drugim akordom)
    for (let i = 0; i < linije.length - 1; i++) if (linije[i].akordi.length && linije[i + 1].vrsta === 'tekst') return linije[i].akordi[0];
    for (const l of linije) if (l.akordi.length) return l.akordi[0];
    return null;
  }

  const MOLSKI = /^(m(?!aj)|mol|min|mi(?!s))/;
  /** Tonalitet: prvi akord pjesme (vrlo dobra procjena za narodne/tamburaške pjesme). */
  function tonalitet(linije, pomak, opcije) {
    const a = prviAkord(linije);
    if (!a) return '';
    const src = notacijaPjesme(linije);
    const v = visina(a.ton, src) + (pomak || 0);
    const mol = MOLSKI.test(a.vrsta);
    const pr = odaberiPredznak(linije, pomak, opcije);
    return imeTona(v, { ...opcije, predznak: pr }) + (mol ? 'm' : '');
  }

  const B_DUR = [5, 10, 3, 8, 1, 6]; // F, B, Es, As, Des, Ges
  const B_MOL = [2, 7, 0, 5, 10, 3]; // d, g, c, f, b, es
  function odaberiPredznak(linije, pomak, opcije) {
    if (opcije.predznak === '#' || opcije.predznak === 'b') return opcije.predznak;
    const a = prviAkord(linije);
    if (!a) return '#';
    const src = notacijaPjesme(linije);
    const v = (visina(a.ton, src) + (pomak || 0) + 120) % 12;
    const mol = MOLSKI.test(a.vrsta);
    return (mol ? B_MOL : B_DUR).includes(v) ? 'b' : '#';
  }

  function prepisiAkord(a, pomak, src, opcije) {
    if (a.mali) return imeTona(visina(a.ton, src) + pomak, opcije).toLowerCase() + a.vrsta.slice(1);
    const ton = imeTona(visina(a.ton, src) + pomak, opcije);
    let vrsta = a.vrsta;
    if (opcije.notacija === 'en' || pomak) vrsta = vrsta.replace(/^mol$/, 'm');
    const bas = a.bas ? '/' + imeTona(visina(a.bas, src) + pomak, opcije) : '';
    return ton + vrsta + bas;
  }

  /** Vrati linije s transponiranim akordima (poravnanje stupaca se čuva). */
  function transponiraj(linije, pomak, opcije) {
    opcije = opcije || {};
    const src = notacijaPjesme(linije);
    const ciljNot = opcije.notacija || 'hr';
    const nista = !pomak && ciljNot === src && !opcije.predznakRucno;
    const pr = odaberiPredznak(linije, pomak, opcije);
    const op = { notacija: ciljNot, predznak: pr };
    return linije.map((l) => {
      if (l.vrsta !== 'akordi' || nista) return { ...l, dijelovi: dijelovi(l.linija, l.akordi.map((a) => ({ ...a, novi: a.tekst }))) };
      const nova = l.akordi.map((a) => ({ ...a, novi: prepisiAkord(a, pomak, src, op) }));
      // složi liniju: svaki akord na svoj izvorni stupac; ako je prethodni akord duži,
      // pomakni ga udesno, ali zadrži barem jedan razmak. Oznake ("Ref:", "2x") ostaju.
      let out = '';
      let zadnji = 0;
      const nd = [];
      const izvor = l.linija;
      for (const a of nova) {
        out += izvor.slice(zadnji, a.stupac);
        let visak = out.length - a.stupac;
        while (visak > 0 && / {2}$/.test(out)) { out = out.slice(0, -1); visak--; }
        if (out.length < a.stupac) out = out.padEnd(a.stupac, ' ');
        nd.push({ stupac: out.length, duljina: a.novi.length, tekst: a.novi });
        out += a.novi;
        zadnji = a.stupac + a.tekst.length;
      }
      let rep = izvor.slice(zadnji);
      out += rep;
      return { ...l, linija: out, dijelovi: dijeloviIzPozicija(out, nd) };
    });
  }

  function dijelovi(linija, akordi) {
    return dijeloviIzPozicija(linija, akordi.map((a) => ({ stupac: a.stupac, duljina: a.tekst.length, tekst: a.novi })));
  }
  function dijeloviIzPozicija(linija, pozicije) {
    const out = [];
    let i = 0;
    for (const p of pozicije) {
      if (p.stupac > i) out.push({ t: linija.slice(i, p.stupac) });
      out.push({ t: p.tekst, akord: true });
      i = p.stupac + p.duljina;
    }
    if (i < linija.length) out.push({ t: linija.slice(i) });
    return out;
  }

  /** Popis korištenih akorda (bez ponavljanja) nakon transpozicije. */
  function korišteniAkordi(transponirane) {
    const s = new Set();
    for (const l of transponirane) if (l.dijelovi) for (const d of l.dijelovi) if (d.akord) s.add(d.t);
    return [...s];
  }

  /** ChordPro ([C]tekst) → akordi iznad teksta */
  function izChordPro(tekst) {
    const meta = {};
    const out = [];
    for (const red of tekst.replace(/\r\n?/g, '\n').split('\n')) {
      const dir = /^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i.exec(red);
      if (dir) {
        const k = dir[1].toLowerCase(), v = dir[2] || '';
        if (k === 't' || k === 'title') meta.naslov = v;
        else if (k === 'st' || k === 'subtitle' || k === 'artist') meta.izvodjac = v;
        else if (k === 'key') meta.tonalitet = v;
        else if (k === 'c' || k === 'comment' || k === 'ci') out.push(v);
        else if (k === 'soc' || k === 'start_of_chorus') out.push('Ref:');
        continue;
      }
      if (!/\[[^\]]+\]/.test(red)) { out.push(red); continue; }
      let akordi = '', tekstL = '';
      const re = /\[([^\]]+)\]/g;
      let zadnji = 0, m;
      while ((m = re.exec(red))) {
        tekstL += red.slice(zadnji, m.index);
        const st = Math.max(tekstL.length, akordi.length ? akordi.length + 1 : 0);
        akordi = akordi.padEnd(st, ' ') + m[1];
        if (st > tekstL.length) tekstL = tekstL.padEnd(st, ' ');
        zadnji = m.index + m[0].length;
      }
      tekstL += red.slice(zadnji);
      out.push(akordi.replace(/\s+$/, ''));
      if (tekstL.trim()) out.push(tekstL.replace(/\s+$/, ''));
    }
    return { meta, tekst: out.join('\n') };
  }

  /** Ujednači tekst pjesme: prijelomi, tabovi, stari zapisi slova (s" → š). */
  function normaliziraj(t, tab) {
    tab = tab || 8;
    t = t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\u000B\u000C\u2028\u2029]/g, '\n').replace(/\u00A0/g, ' ').replace(/\u0007/g, '');
    t = t.split('\n').map((l) => {
      if (l.includes('\t')) {
        let o = '';
        for (const ch of l) { if (ch === '\t') o += ' '.repeat(tab - (o.length % tab)); else o += ch; }
        l = o;
      }
      return l.replace(/\s+$/, '');
    }).join('\n');
    t = t.replace(/([sS])"/g, (_, s) => (s === 's' ? 'š' : 'Š'))
      .replace(/([cC])"/g, (_, s) => (s === 'c' ? 'č' : 'Č'))
      .replace(/([zZ])"/g, (_, s) => (s === 'z' ? 'ž' : 'Ž'))
      .replace(/([a-zA-Z])([cC])'([a-z])/g, (_, a, c, b) => a + (c === 'c' ? 'ć' : 'Ć') + b);
    t = t.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
    return t;
  }

  const Akordi = { analiziraj, analizirajLiniju, transponiraj, tonalitet, notacijaPjesme, korišteniAkordi, izChordPro, normaliziraj, imeTona, visina, akordiUTokenu };
  if (typeof module !== 'undefined' && module.exports) module.exports = Akordi;
  else root.Akordi = Akordi;
})(typeof self !== 'undefined' ? self : this);
