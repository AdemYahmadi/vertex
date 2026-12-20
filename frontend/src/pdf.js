const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
  584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
  278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222,
  500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
  500, 334, 260, 334, 584,
];

const WIN_ANSI_EXTRA = {
  "€": [0x80, 556],
  "‚": [0x82, 222],
  ƒ: [0x83, 556],
  "„": [0x84, 333],
  "…": [0x85, 1000],
  "†": [0x86, 556],
  "‡": [0x87, 556],
  ˆ: [0x88, 333],
  "‰": [0x89, 1000],
  Š: [0x8a, 667],
  "‹": [0x8b, 333],
  Œ: [0x8c, 1000],
  Ž: [0x8e, 611],
  "‘": [0x91, 222],
  "’": [0x92, 222],
  "“": [0x93, 333],
  "”": [0x94, 333],
  "•": [0x95, 350],
  "–": [0x96, 556],
  "—": [0x97, 1000],
  "˜": [0x98, 333],
  "™": [0x99, 1000],
  š: [0x9a, 500],
  "›": [0x9b, 333],
  œ: [0x9c, 944],
  ž: [0x9e, 500],
  Ÿ: [0x9f, 667],
};

const LATIN1_WIDTHS = { ß: 611, Æ: 1000, æ: 889, Ø: 778, ø: 611 };

function widthOf(ch) {
  const code = ch.charCodeAt(0);
  if (code >= 32 && code <= 126) return HELVETICA_WIDTHS[code - 32];
  if (LATIN1_WIDTHS[ch]) return LATIN1_WIDTHS[ch];
  const base = ch.normalize("NFD").charCodeAt(0);
  if (base >= 32 && base <= 126) return HELVETICA_WIDTHS[base - 32];
  return 556;
}

function encodeChar(ch) {
  const extra = WIN_ANSI_EXTRA[ch];
  if (extra) return extra;
  const code = ch.charCodeAt(0);
  if ((code >= 32 && code <= 126) || (code >= 0xa0 && code <= 0xff))
    return [code, widthOf(ch)];
  const base = ch.normalize("NFD")[0];
  if (base !== ch && base.charCodeAt(0) < 0x100) return encodeChar(base);
  return [0x3f, 556];
}

export function encodeWinAnsi(text) {
  let str = "";
  let width = 0;
  for (const ch of text.normalize("NFKC")) {
    const [code, w] = encodeChar(ch);
    width += w;
    if (code === 0x28 || code === 0x29 || code === 0x5c)
      str += "\\" + String.fromCharCode(code);
    else if (code < 32 || code > 126)
      str += "\\" + code.toString(8).padStart(3, "0");
    else str += String.fromCharCode(code);
  }
  return { str, width };
}

const num = (n) => (Math.round(n * 100) / 100).toString();

function textLayer(words, pageHeight, font = "F1") {
  if (!words?.length) return "";
  let ops = "BT 3 Tr";
  for (const w of words) {
    if (!(w.size > 0) || !(w.width > 0)) continue;
    const { str, width } = encodeWinAnsi(w.text);
    if (!str || !width) continue;
    const scale = (100 * w.width * 1000) / (width * w.size);
    ops += ` /${font} ${num(w.size)} Tf ${num(scale)} Tz 1 0 0 1 ${num(w.x)} ${num(
      pageHeight - w.baseline,
    )} Tm (${str}) Tj`;
  }
  return `${ops} ET`;
}

export function buildPdf(pages) {
  const N = pages.length,
    parts = [],
    off = [];
  let len = 0;
  const toBytes = (s) => {
    const a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 0xff;
    return a;
  };
  const push = (b) => {
    parts.push(b);
    len += b.length;
  };
  const pushStr = (s) => push(toBytes(s));
  const begin = (n) => {
    off[n] = len;
  };
  pushStr("%PDF-1.4\n");
  begin(1);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  const kids = pages.map((_, i) => `${4 + i * 3} 0 R`).join(" ");
  begin(2);
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${N} >>\nendobj\n`);
  begin(3);
  pushStr(
    "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
  );
  pages.forEach((pg, i) => {
    const pageN = 4 + i * 3,
      imgN = 5 + i * 3,
      contN = 6 + i * 3;
    begin(pageN);
    pushStr(
      `${pageN} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pg.W} ${pg.H}] /Resources << /XObject << /Im0 ${imgN} 0 R >> /Font << /F1 3 0 R >> >> /Contents ${contN} 0 R >>\nendobj\n`,
    );
    begin(imgN);
    pushStr(
      `${imgN} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.W} /Height ${pg.H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`,
    );
    push(pg.jpeg);
    pushStr("\nendstream\nendobj\n");
    const text = textLayer(pg.words, pg.H);
    const content = `q ${pg.W} 0 0 ${pg.H} 0 0 cm /Im0 Do Q${text ? `\n${text}` : ""}`;
    begin(contN);
    pushStr(
      `${contN} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`,
    );
  });
  const totalObjs = 3 + N * 3,
    xrefStart = len;
  let xref = `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= totalObjs; n++)
    xref += String(off[n]).padStart(10, "0") + " 00000 n \n";
  pushStr(xref);
  pushStr(
    `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`,
  );
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
