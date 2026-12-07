/* Pjesmarica – izvoz: Word (.docx, izrađen u pregledniku) i PDF (ispis → Spremi kao PDF). Svi dokumenti imaju isti oblik. */
const Izvoz = (() => {
  // ---------- ZIP (bez kompresije) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(datoteke) {
    const enc = new TextEncoder();
    const dijelovi = [], sredisnji = [];
    let pomak = 0;
    for (const f of datoteke) {
      const ime = enc.encode(f.ime), pod = typeof f.sadrzaj === 'string' ? enc.encode(f.sadrzaj) : f.sadrzaj;
      const crc = crc32(pod);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, pod.length, true); lh.setUint32(22, pod.length, true); lh.setUint16(26, ime.length, true);
      dijelovi.push(new Uint8Array(lh.buffer), ime, pod);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, pod.length, true); ch.setUint32(24, pod.length, true); ch.setUint16(28, ime.length, true);
      ch.setUint32(42, pomak, true);
      sredisnji.push(new Uint8Array(ch.buffer), ime);
      pomak += 30 + ime.length + pod.length;
    }
    const velS = sredisnji.reduce((a, b) => a + b.length, 0);
    const kraj = new DataView(new ArrayBuffer(22));
    kraj.setUint32(0, 0x06054b50, true); kraj.setUint16(8, datoteke.length, true); kraj.setUint16(10, datoteke.length, true);
    kraj.setUint32(12, velS, true); kraj.setUint32(16, pomak, true);
    return new Blob([...dijelovi, ...sredisnji, new Uint8Array(kraj.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const OLIV = '4B5320', SIVA = '5B5E62';

  function run(tekst, o = {}) {
    const rpr = [
      `<w:rFonts w:ascii="${o.font || 'Arial'}" w:hAnsi="${o.font || 'Arial'}" w:cs="${o.font || 'Arial'}"/>`,
      o.b ? '<w:b/>' : '', o.i ? '<w:i/>' : '', o.boja ? `<w:color w:val="${o.boja}"/>` : '', o.m ? '<w:highlight w:val="yellow"/>' : '',
      `<w:sz w:val="${o.vel || 22}"/><w:szCs w:val="${o.vel || 22}"/>`,
    ].join('');
    return `<w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${x(tekst)}</w:t></w:r>`;
  }
  function para(runs, o = {}) {
    const ppr = [
      o.prijelom ? '<w:pageBreakBefore/>' : '', o.drziUz ? '<w:keepNext/>' : '',
      `<w:spacing w:before="${o.prije || 0}" w:after="${o.poslije || 0}" w:line="${o.linija || 240}" w:lineRule="auto"/>`,
      o.crta ? `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="C9CBA3"/></w:pBdr>` : '',
    ].join('');
    return `<w:p><w:pPr>${ppr}</w:pPr>${runs}</w:p>`;
  }

  /** stavke: [{pjesma, pomak}] ; opcije: {naslov (set lista), notacija, predznak} */
  function wordXml(stavke, opcije) {
    const tijelo = [];
    let prvi = true;
    if (opcije.naslov) {
      tijelo.push(para(run(opcije.naslov, { b: true, vel: 44, boja: OLIV }), { poslije: 240 }));
      stavke.forEach((s, i) => tijelo.push(para(run(`${i + 1}. ${s.pjesma.naslov}`, { vel: 24 }) + run(`  ${s.pjesma.izvodjac || ''}  ${App.kljucPjesme(s.pjesma, s.pomak)}`, { vel: 20, boja: SIVA }), { poslije: 60 })));
      prvi = false;
    }
    for (const { pjesma, pomak } of stavke) {
      const t = App.transponirano(pjesma, pomak);
      const maks = Math.max(1, ...t.map((l) => l.linija.length));
      const vel = maks > 84 ? Math.max(14, Math.floor(20 * 84 / maks)) : 20; // pola točke: 20 = 10pt
      tijelo.push(para(run(pjesma.naslov, { b: true, vel: 34, boja: OLIV }), { prijelom: !prvi, poslije: 20, drziUz: true }));
      prvi = false;
      if (pjesma.izvodjac) tijelo.push(para(run(pjesma.izvodjac, { b: true, vel: 22, boja: SIVA }), { poslije: 20, drziUz: true }));
      tijelo.push(para(run(App.infoRed(pjesma, pomak), { vel: 17, boja: '8A8D91' }), { poslije: 200, crta: true, drziUz: true }));
      for (let i = 0; i < t.length; i++) {
        const l = t[i];
        if (l.vrsta === 'prazno') { tijelo.push(para(run(' ', { font: 'Courier New', vel }))); continue; }
        const ak = l.vrsta === 'akordi';
        const runovi = ak ? run(l.linija, { font: 'Courier New', vel, b: true, boja: OLIV })
          : App.segmenti(l.linija, t.oblik && t.oblik[i]).map((d) => run(d.t, { font: 'Courier New', vel, b: d.b, i: d.i, m: d.m })).join('');
        tijelo.push(para(runovi, { drziUz: ak }));
      }
    }
    const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="907" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr>';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${tijelo.join('')}${sect}</w:body></w:document>`;
  }

  function word(stavke, opcije = {}, imeDatoteke) {
    const datoteke = [
      { ime: '[Content_Types].xml', sadrzaj: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>' },
      { ime: '_rels/.rels', sadrzaj: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' },
      { ime: 'docProps/core.xml', sadrzaj: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${x(opcije.naslov || (stavke[0] && stavke[0].pjesma.naslov) || 'Pjesmarica')}</dc:title><dc:creator>Pjesmarica</dc:creator></cp:coreProperties>` },
      { ime: 'word/document.xml', sadrzaj: wordXml(stavke, opcije) },
    ];
    preuzmi(zip(datoteke), (imeDatoteke || 'Pjesmarica') + '.docx');
  }

  function preuzmi(blob, ime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = ime.replace(/[\\/:*?"<>|]+/g, '_');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---------- PDF / ispis ----------
  function pdf(stavke, opcije = {}, imeDatoteke) {
    const el = document.getElementById('ispis');
    const html = [];
    if (opcije.naslov) {
      html.push(`<section class="isp-pjesma isp-naslovna"><h1>${x(opcije.naslov)}</h1><ol>${stavke.map((s) => `<li>${x(s.pjesma.naslov)} <span>${x(s.pjesma.izvodjac || '')} · ${x(App.kljucPjesme(s.pjesma, s.pomak))}</span></li>`).join('')}</ol></section>`);
    }
    for (const { pjesma, pomak } of stavke) {
      const t = App.transponirano(pjesma, pomak);
      const maks = Math.max(1, ...t.map((l) => l.linija.length));
      const vel = maks > 84 ? Math.max(7, 10.5 * 84 / maks) : 10.5;
      html.push(`<section class="isp-pjesma"><h1>${x(pjesma.naslov)}</h1>${pjesma.izvodjac ? `<p class="isp-izv">${x(pjesma.izvodjac)}</p>` : ''}<p class="isp-info">${x(App.infoRed(pjesma, pomak))}</p><div class="tekst${opcije.stupci ? ' stupci' : ''}" style="font-size:${vel.toFixed(1)}pt">${App.htmlTeksta(t)}</div></section>`);
    }
    el.innerHTML = html.join('');
    const stari = document.title;
    document.title = imeDatoteke || 'Pjesmarica';
    const kraj = () => { document.title = stari; el.innerHTML = ''; window.removeEventListener('afterprint', kraj); };
    window.addEventListener('afterprint', kraj);
    setTimeout(() => window.print(), 50);
  }

  // ---------- ZIP sa sažimanjem (paket pjesmarice) ----------
  async function sazmi(u8) {
    const cs = new CompressionStream('deflate-raw');
    return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(cs)).arrayBuffer());
  }
  /** datoteke: [{ime, sadrzaj (string|Uint8Array), sazmi}] */
  async function zipPaket(datoteke) {
    const enc = new TextEncoder();
    const dijelovi = [], sredisnji = [];
    let pomak = 0;
    for (const f of datoteke) {
      const ime = enc.encode(f.ime);
      const pod = typeof f.sadrzaj === 'string' ? enc.encode(f.sadrzaj) : f.sadrzaj;
      const crc = crc32(pod);
      let zap = pod, nacin = 0;
      if (f.sazmi && typeof CompressionStream !== 'undefined') { zap = await sazmi(pod); nacin = 8; }
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, nacin, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, zap.length, true); lh.setUint32(22, pod.length, true); lh.setUint16(26, ime.length, true);
      dijelovi.push(new Uint8Array(lh.buffer), ime, zap);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, nacin, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, zap.length, true); ch.setUint32(24, pod.length, true); ch.setUint16(28, ime.length, true);
      ch.setUint32(42, pomak, true);
      sredisnji.push(new Uint8Array(ch.buffer), ime);
      pomak += 30 + ime.length + zap.length;
    }
    const velS = sredisnji.reduce((a, b) => a + b.length, 0);
    const kraj = new DataView(new ArrayBuffer(22));
    kraj.setUint32(0, 0x06054b50, true); kraj.setUint16(8, datoteke.length, true); kraj.setUint16(10, datoteke.length, true);
    kraj.setUint32(12, velS, true); kraj.setUint32(16, pomak, true);
    return new Blob([...dijelovi, ...sredisnji, new Uint8Array(kraj.buffer)], { type: 'application/zip' });
  }

  return { word, pdf, preuzmi, zipPaket };
})();
