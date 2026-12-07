/* Pjesmarica – uvoz: .docx, .txt, ChordPro, sigurnosna kopija (.json) i zalijepljeni tekst */
const Uvoz = (() => {
  // ---------- čitanje .docx u pregledniku ----------
  async function inflateRaw(podaci) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([podaci]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function zipStavka(buf, ime) {
    const v = new DataView(buf);
    let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Datoteka nije ispravan .docx');
    let p = v.getUint32(e + 16, true);
    const n = v.getUint16(e + 10, true);
    const dek = new TextDecoder();
    for (let i = 0; i < n; i++) {
      const nacin = v.getUint16(p + 10, true), vel = v.getUint32(p + 20, true);
      const fl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
      const lho = v.getUint32(p + 42, true);
      const fime = dek.decode(new Uint8Array(buf, p + 46, fl));
      if (fime === ime) {
        const lfl = v.getUint16(lho + 26, true), lxl = v.getUint16(lho + 28, true);
        const pod = new Uint8Array(buf, lho + 30 + lfl + lxl, vel);
        return nacin === 0 ? pod : inflateRaw(pod);
      }
      p += 46 + fl + xl + cl;
    }
    throw new Error('U .docx nema teksta');
  }
  /** Svi zapisi u zip datoteci: [{ime, podaci() → Promise<Uint8Array>}] */
  function zipPopis(buf) {
    const v = new DataView(buf);
    let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Datoteka nije ispravan zip');
    let p = v.getUint32(e + 16, true);
    const n = v.getUint16(e + 10, true);
    const dek = new TextDecoder();
    const out = [];
    for (let i = 0; i < n; i++) {
      const nacin = v.getUint16(p + 10, true), vel = v.getUint32(p + 20, true);
      const fl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
      const lho = v.getUint32(p + 42, true);
      const ime = dek.decode(new Uint8Array(buf, p + 46, fl));
      out.push({ ime, podaci: async () => {
        const lfl = v.getUint16(lho + 26, true), lxl = v.getUint16(lho + 28, true);
        const pod = new Uint8Array(buf, lho + 30 + lfl + lxl, vel);
        return nacin === 0 ? pod : inflateRaw(pod);
      } });
      p += 46 + fl + xl + cl;
    }
    return out;
  }
  async function citajPaket(file) {
    const popis = zipPopis(await file.arrayBuffer());
    const glavni = popis.find((z) => z.ime === 'pjesmarica.json');
    if (!glavni) throw new Error(file.name + ': nije paket Pjesmarice (nema pjesmarica.json)');
    const paket = JSON.parse(new TextDecoder().decode(await glavni.podaci()));
    return { paket, naslov: `Paket: ${(paket.pjesme || []).length} pjesama, ${(paket.setliste || []).length} set lista` };
  }

  const ent = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(d)).replace(/&#x([0-9a-f]+);/gi, (_, d) => String.fromCharCode(parseInt(d, 16))).replace(/&amp;/g, '&');
  async function docxTekst(buf) {
    const xml = new TextDecoder().decode(await zipStavka(buf, 'word/document.xml'));
    const out = [];
    for (const p of xml.split(/<\/w:p>/)) {
      if (!/<w:p[ >]/.test(p)) continue;
      let red = '';
      const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br(?:\s[^>]*)?\/>|<w:cr\/>/g;
      let m;
      while ((m = re.exec(p))) red += m[1] !== undefined ? ent(m[1]) : (m[0].startsWith('<w:tab') ? '\t' : '\n');
      out.push(red);
    }
    return out.join('\n');
  }
  async function tekstDatoteke(file) {
    const buf = await file.arrayBuffer();
    let t = new TextDecoder('utf-8').decode(buf);
    if (t.includes('\uFFFD')) t = new TextDecoder('windows-1250').decode(buf);
    return t;
  }

  // ---------- od teksta do pjesme ----------
  const imaChordPro = (t) => /\[[A-H][^\]\s]{0,8}\]/.test(t) || /^\s*\{(t|title)\s*:/im.test(t);
  function izTeksta(sirovo, imeDatoteke) {
    let meta = {};
    if (imaChordPro(sirovo)) { const r = Akordi.izChordPro(sirovo); meta = r.meta; sirovo = r.tekst; }
    let tekst = Akordi.normaliziraj(sirovo);
    let naslov = meta.naslov || (imeDatoteke ? imeDatoteke.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() : '');
    let izvodjac = meta.izvodjac || '';
    const redovi = tekst.split('\n');
    const prvi = (redovi[0] || '').trim();
    if (!meta.naslov && prvi && prvi.length < 70 && Akordi.analizirajLiniju(prvi).vrsta === 'tekst') {
      const k = (s) => App.kljuc(s);
      if (!naslov || k(prvi) === k(naslov) || k(naslov).startsWith(k(prvi))) {
        naslov = prvi; redovi.shift();
        // drugi red "Izvođač" ili "- Izvođač -"
        while (redovi.length && !redovi[0].trim()) redovi.shift();
        const drugi = (redovi[0] || '').trim();
        const mIzv = /^(?:izvođač|izvodjac|izvodi)\s*:\s*(.+)$/i.exec(drugi);
        if (mIzv) { izvodjac = mIzv[1]; redovi.shift(); }
        tekst = redovi.join('\n').replace(/^\n+/, '');
      }
    }
    if (naslov && naslov === naslov.toUpperCase() && /[A-ZČĆŠŽĐ]{3}/.test(naslov)) naslov = naslov.charAt(0) + naslov.slice(1).toLocaleLowerCase('hr');
    return { naslov: naslov || 'Nova pjesma', izvodjac, tekst };
  }

  async function izDatoteke(file) {
    const ime = file.name;
    if (/\.zip$/i.test(ime)) return [await citajPaket(file)];
    if (/\.json$/i.test(ime)) {
      const j = JSON.parse(await tekstDatoteke(file));
      if (j.vrsta === 'pjesmarica-kopija') return [{ kopija: j, naslov: `Sigurnosna kopija (${(j.pjesme || []).length} pjesama, ${(j.setliste || []).length} set lista)` }];
      const lista = Array.isArray(j) ? j : (j.pjesme || []);
      return lista.map((p) => ({ naslov: p.naslov || p.title || 'Bez naslova', izvodjac: p.izvodjac || p.artist || '', tekst: Akordi.normaliziraj(p.tekst || p.text || ''), kategorije: p.kategorije || [] }));
    }
    if (/\.docx$/i.test(ime)) return [izTeksta(await docxTekst(await file.arrayBuffer()), ime)];
    if (/\.doc$/i.test(ime)) throw new Error(ime + ': stari .doc format – otvori u Wordu i spremi kao .docx');
    if (/\.pdf$/i.test(ime)) throw new Error(ime + ': PDF još nije podržan – kopiraj tekst i koristi „Zalijepi tekst“');
    return [izTeksta(await tekstDatoteke(file), ime)];
  }

  return { izDatoteke, izTeksta };
})();
