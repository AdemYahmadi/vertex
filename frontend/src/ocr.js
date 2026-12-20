import { createWorker } from "tesseract.js";

const OCR_LANGS = ["deu", "eng"];
const OCR_MAX_SIDE = 2500;
const MIN_CONFIDENCE = 20;

let workerPromise = null;

function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker(OCR_LANGS, 1);
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

export async function releaseOcr() {
  const pending = workerPromise;
  workerPromise = null;
  if (!pending) return;
  try {
    await (await pending).terminate();
  } catch {}
}

function toBlob(canvas) {
  return new Promise((res, rej) =>
    canvas.toBlob(
      (b) => (b ? res(b) : rej(new Error("Encoding failed"))),
      "image/jpeg",
      0.92,
    ),
  );
}

async function ocrSource(canvas, jpeg) {
  const k = Math.min(1, OCR_MAX_SIDE / Math.max(canvas.width, canvas.height));
  if (k === 1) return { source: new Blob([jpeg], { type: "image/jpeg" }), k };
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(canvas.width * k));
  small.height = Math.max(1, Math.round(canvas.height * k));
  const ctx = small.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  try {
    return { source: await toBlob(small), k: small.width / canvas.width };
  } finally {
    small.width = small.height = 0;
  }
}

export function wordsFromPage(page, k = 1) {
  const words = [];
  for (const block of page.blocks || [])
    for (const par of block.paragraphs || [])
      for (const line of par.lines || []) {
        const lb = line.bbox;
        const size = (lb.y1 - lb.y0) / k;
        const bl = line.baseline;
        const slope =
          bl && bl.x1 !== bl.x0 ? (bl.y1 - bl.y0) / (bl.x1 - bl.x0) : 0;
        for (const w of line.words || []) {
          const text = w.text.trim();
          if (!text || w.confidence < MIN_CONFIDENCE) continue;
          const { x0, x1, y1 } = w.bbox;
          const baseline = bl ? bl.y0 + slope * ((x0 + x1) / 2 - bl.x0) : y1;
          words.push({
            text,
            x: x0 / k,
            width: (x1 - x0) / k,
            baseline: baseline / k,
            size,
          });
        }
      }
  return words;
}

export async function recognizeWords(canvas, jpeg) {
  const { source, k } = await ocrSource(canvas, jpeg);
  const worker = await getWorker();
  const { data } = await worker.recognize(
    source,
    {},
    { blocks: true, text: false },
  );
  return wordsFromPage(data, k);
}
