// Ponos : bilan de santé au format PDF (A4), généré dans le navigateur.
// jsPDF (js/vendor, licence MIT) est chargé à la première utilisation et mis en cache
// par le service worker : le PDF se fabrique aussi hors ligne, rien ne passe par un serveur tiers.
//
// buildReportPdf(report) reçoit un bilan déjà mis en mots par l'appli (libellés, dates)
// et une fonction loadFile(episodeId, fileId) → data URL pour les photos.

let jsPdfReady = null;
function loadJsPdf() {
  if (globalThis.jspdf?.jsPDF) return Promise.resolve(globalThis.jspdf.jsPDF);
  if (!jsPdfReady) {
    jsPdfReady = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = new URL("./vendor/jspdf.umd.min.js", import.meta.url).href;
      s.onload = () => (globalThis.jspdf?.jsPDF ? resolve(globalThis.jspdf.jsPDF) : reject(new Error("jsPDF absent")));
      s.onerror = () => { jsPdfReady = null; reject(new Error("jsPDF introuvable")); };
      document.head.appendChild(s);
    });
  }
  return jsPdfReady;
}

// Les polices standard du PDF ne connaissent ni les espaces fines de Intl (fr-FR) ni les émojis
const clean = s => String(s ?? "").replace(/[   ]/g, " ").replace(/[​-‍️]/g, "")
  .replace(/[\u{1F000}-\u{1FFFF}]/gu, "").replace(/[☀-➿]/g, "");

function imageSize(src) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const INK = [31, 30, 28];
const MUTED = [110, 104, 96];
const LINE = [229, 223, 212];
const PAPER = [246, 243, 237];
const ACCENT = [164, 71, 63];      // sanguine, l'accent de l'appli
const LEVELS = {                   // couleurs de l'intensité, comme dans l'appli
  0: [143, 170, 150], low: [196, 170, 84], mid: [214, 133, 64], high: [196, 84, 62], max: [150, 40, 52]
};
const level = n => (n === 0 ? LEVELS[0] : n <= 3 ? LEVELS.low : n <= 6 ? LEVELS.mid : n <= 8 ? LEVELS.high : LEVELS.max);

export async function buildReportPdf(r) {
  const JsPDF = await loadJsPdf();
  const pdf = new JsPDF({ unit: "mm", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 16;
  const CW = W - 2 * M;
  let y = M;

  const color = c => pdf.setTextColor(c[0], c[1], c[2]);
  const fill = c => pdf.setFillColor(c[0], c[1], c[2]);
  const draw = c => pdf.setDrawColor(c[0], c[1], c[2]);
  const font = (style, size) => { pdf.setFont("helvetica", style); pdf.setFontSize(size); };
  const lineH = size => size * 0.3528 * 1.4;
  const ensure = need => { if (y + need > H - 18) { pdf.addPage(); y = M; return true; } return false; };

  function para(text, { size = 10, style = "normal", c = INK, gap = 1.2, width = CW, x = M } = {}) {
    if (!text) return;
    font(style, size); color(c);
    const lines = pdf.splitTextToSize(clean(text), width);
    for (const ln of lines) { ensure(lineH(size)); pdf.text(ln, x, y + size * 0.3528); y += lineH(size); }
    y += gap;
  }

  // Libellé à gauche, valeur à droite (sur la même ligne)
  function labelled(label, value, { size = 9.5, labelW = 34 } = {}) {
    if (!value) return;
    font("bold", size); color(MUTED);
    const lines = pdf.splitTextToSize(clean(value), CW - labelW);
    ensure(lineH(size));
    pdf.text(clean(label), M, y + size * 0.3528);
    font("normal", size); color(INK);
    for (const ln of lines) { ensure(lineH(size)); pdf.text(ln, M + labelW, y + size * 0.3528); y += lineH(size); }
    y += 0.6;
  }

  function rule(gap = 3) {
    draw(LINE); pdf.setLineWidth(0.3);
    pdf.line(M, y, W - M, y);
    y += gap;
  }

  /* ---------- En-tête ---------- */
  font("bold", 8); color(MUTED);
  pdf.text(clean("PONOS · CARNET DE SANTÉ"), M, y + 2);
  pdf.text(clean(`Généré le ${r.generatedOn}`), W - M, y + 2, { align: "right" });
  y += 9;
  font("bold", 19); color(INK);
  for (const ln of pdf.splitTextToSize(clean(r.title), CW)) { pdf.text(ln, M, y + 5); y += 8; }
  font("normal", 10); color(MUTED);
  pdf.text(clean(r.subtitle), M, y + 3);
  y += 7;
  draw(ACCENT); pdf.setLineWidth(0.6);
  pdf.line(M, y, M + 18, y);
  y += 7;

  // Patient / destinataire
  fill(PAPER); draw(LINE);
  const boxTop = y;
  y += 4;
  const startY = y;
  labelled("Patient", r.patient.name);
  if (r.patient.birth) labelled("Né(e) le", r.patient.birth);
  labelled("Période", r.period);
  if (r.doctor) labelled("À l’attention de", r.doctor);
  const boxH = y - boxTop + 2;
  pdf.setLineWidth(0.25);
  pdf.roundedRect(M - 3, boxTop, CW + 6, boxH, 2, 2, "S");
  y = Math.max(y, startY) + 6;

  // Message d'introduction (facultatif)
  if (r.intro) { para(r.intro, { size: 9.5, c: MUTED, style: "italic", gap: 4 }); }

  /* ---------- Sommaire (bilan à plusieurs suivis) ---------- */
  if (r.episodes.length > 1) {
    para("Sommaire", { size: 12, style: "bold", c: ACCENT, gap: 1 });
    rule(2.5);
    for (const ep of r.episodes) {
      ensure(lineH(9.5) * 2);
      font("bold", 9.5); color(INK);
      pdf.text(clean(ep.title), M, y + 3.4);
      font("normal", 9); color(MUTED);
      const right = clean(`${ep.stats.count} jour${ep.stats.count > 1 ? "s" : ""} noté${ep.stats.count > 1 ? "s" : ""}${ep.stats.max != null ? ` · pic ${ep.stats.max}/10` : ""}`);
      pdf.text(right, W - M, y + 3.4, { align: "right" });
      y += lineH(9.5);
      para(`${ep.typeName}${ep.zone ? ` · ${ep.zone}` : ""} · ${ep.dates}`, { size: 8.5, c: MUTED, gap: 1.5 });
    }
    y += 3;
  }

  if (!r.episodes.length) {
    para("Aucun suivi sur cette période.", { c: MUTED, style: "italic" });
  }

  /* ---------- Chaque suivi ---------- */
  for (const [i, ep] of r.episodes.entries()) {
    if (i > 0 || r.episodes.length > 1) ensure(70);
    y += 2;
    // Bandeau du suivi
    fill(PAPER);
    pdf.rect(M - 3, y - 1, CW + 6, 13, "F");
    fill(ACCENT);
    pdf.rect(M - 3, y - 1, 1.6, 13, "F");
    font("bold", 13); color(INK);
    pdf.text(clean(ep.title), M + 1, y + 5);
    font("normal", 8.5); color(MUTED);
    pdf.text(clean(`${ep.kindLabel} · ${ep.typeName}${ep.zone ? ` · ${ep.zone}` : ""}`), M + 1, y + 10);
    font("bold", 8.5); color(ep.closed ? MUTED : ACCENT);
    pdf.text(clean(ep.closed ? "TERMINÉ" : "EN COURS"), W - M, y + 5, { align: "right" });
    y += 16;

    labelled("Dates", ep.dates);
    labelled("Jours notés", String(ep.stats.count));
    if (ep.stats.avg != null) labelled("Intensité", `moyenne ${ep.stats.avg}/10, pic ${ep.stats.max}/10`);
    if (ep.topSymptoms) labelled("Symptômes", ep.topSymptoms);
    if (ep.notes) labelled("Contexte", ep.notes);
    y += 2;

    // Courbe d'intensité : une barre par jour
    const series = ep.series || [];
    if (series.some(s => s.v != null && s.v >= 0)) {
      ensure(36);
      const chartH = 24, n = series.length;
      const step = CW / Math.max(n, 1);
      const bw = Math.max(0.6, Math.min(5, step * 0.7));
      draw(LINE); pdf.setLineWidth(0.2);
      for (const g of [0, 5, 10]) {
        const gy = y + chartH - (g / 10) * chartH;
        pdf.line(M + 6, gy, W - M, gy);
        font("normal", 6.5); color(MUTED);
        pdf.text(String(g), M + 4.5, gy + 1, { align: "right" });
      }
      const plotW = CW - 6;
      const pstep = plotW / Math.max(n, 1);
      series.forEach((s, k) => {
        const x = M + 6 + k * pstep + (pstep - bw) / 2;
        if (s.v == null) return;
        if (s.v < 0) { fill(LINE); pdf.circle(x + bw / 2, y + chartH - 0.8, 0.6, "F"); return; }
        const h = Math.max(0.8, (s.v / 10) * chartH);
        fill(level(s.v));
        pdf.rect(x, y + chartH - h, bw, h, "F");
      });
      font("normal", 7); color(MUTED);
      pdf.text(clean(series[0].label), M + 6, y + chartH + 4);
      pdf.text(clean(series[n - 1].label), W - M, y + chartH + 4, { align: "right" });
      y += chartH + 9;
    }

    // Journal, jour par jour
    if (ep.entries.length) {
      para("Journal", { size: 11, style: "bold", c: ACCENT, gap: 0.5 });
      rule(2.5);
    } else {
      para("Aucun jour noté sur cette période.", { size: 9.5, c: MUTED, style: "italic" });
    }

    for (const e of ep.entries) {
      ensure(16);
      font("bold", 10); color(INK);
      pdf.text(clean(e.dayLabel), M, y + 3.5);
      if (e.intensity != null) {
        const lbl = clean(`${e.intensity}/10 · ${e.intensityLabel}`);
        font("bold", 8.5);
        const tw = pdf.getTextWidth(lbl) + 5;
        fill(level(e.intensity));
        pdf.roundedRect(W - M - tw, y - 0.2, tw, 5.2, 2.4, 2.4, "F");
        pdf.setTextColor(255, 255, 255);
        pdf.text(lbl, W - M - tw / 2, y + 3.4, { align: "center" });
      }
      y += lineH(10) + 0.5;
      if (e.flow) labelled("Flux", e.flow, { size: 9 });
      if (e.symptoms) labelled("Symptômes", e.symptoms, { size: 9 });
      if (e.care) labelled("Soins", e.care, { size: 9 });
      if (e.note) para(e.note, { size: 9.5, x: M, width: CW, gap: 1 });

      // Photos (pleine taille, réduites dans le PDF)
      if (e.photos?.length && r.loadFile) {
        const maxW = 55, maxH = 55, gapX = 4;
        let x = M, rowH = 0;
        for (const fid of e.photos) {
          let src = null;
          try { src = await r.loadFile(ep.id, fid); } catch { src = null; }
          if (!src) continue;
          const sz = await imageSize(src);
          if (!sz) continue;
          const k = Math.min(maxW / sz.w, maxH / sz.h);
          const w = sz.w * k, h = sz.h * k;
          if (x + w > W - M) { x = M; y += rowH + gapX; rowH = 0; }
          if (ensure(h + 2)) { x = M; rowH = 0; }
          try { pdf.addImage(src, "JPEG", x, y, w, h, undefined, "FAST"); } catch { continue; }
          draw(LINE); pdf.setLineWidth(0.2); pdf.rect(x, y, w, h);
          x += w + gapX;
          rowH = Math.max(rowH, h);
        }
        y += rowH + 3;
      }
      draw(LINE); pdf.setLineWidth(0.15);
      pdf.setLineDashPattern([0.8, 1], 0);
      ensure(3);
      pdf.line(M, y, W - M, y);
      pdf.setLineDashPattern([], 0);
      y += 3.5;
    }
    y += 4;
  }

  /* ---------- Pied de page ---------- */
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    font("normal", 7.5); color(MUTED);
    pdf.text(clean("Informations déclaratives saisies par le patient. Document confidentiel : données de santé."), M, H - 9);
    pdf.text(`${p} / ${pages}`, W - M, H - 9, { align: "right" });
  }

  return pdf.output("blob");
}
