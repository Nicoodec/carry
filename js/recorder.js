// ─────────────────────────────────────────────────────────────
//  CARRY · Grabación de golpes reales
//  Guarda en el iPhone los fotogramas de cada golpe (leído o descartado)
//  para poder enviarlos y afinar la lectura con golpes de verdad.
//  Formato .carryrec: "CARRYREC1" + uint32 (tamaño cabecera) + cabecera JSON
//  + las imágenes JPEG seguidas (tamaños en la cabecera).
// ─────────────────────────────────────────────────────────────
const DBN = 'carry-rec', ST = 'shots', MAX = 60;
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(ST, mode);
    const out = fn(t.objectStore(ST));
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
  });
};

const toBlob = (cv) => new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.88));

export const Recorder = {
  busy: false,
  // tracker: LiveTracker · m: resultado del análisis (ok o descartado)
  async save(tracker, m) {
    if (this.busy) return;
    this.busy = true;
    try {
      const d = tracker.detector;
      const seen = new Set();
      const frames = [...(m.pre || d.pre || []), ...(m.frames || d.post || [])].filter((f) => f && f.rgba && !seen.has(f.t) && seen.add(f.t));
      if (!frames.length) return;
      const cv = document.createElement('canvas');
      const blobs = [];
      for (const f of frames) {
        cv.width = f.w; cv.height = f.h;
        cv.getContext('2d').putImageData(f.rgba, 0, 0);
        blobs.push(await toBlob(cv));
      }
      const b = m.ball || d.ball || {};
      const meta = {
        id: Date.now(), ts: new Date().toISOString(),
        cam: tracker.camLabelRaw || '', config: tracker.config || '', fps: tracker.fpsMeas || 0,
        w: frames[0].w, h: frames[0].h,
        ball: { x: b.x, y: b.y, r: b.r, contrast: b.contrast, bg: b.bg, peak: b.peak ?? b.luma, samples: b.samples },
        cfg: { targetDir: d.cfg.targetDir, expR: d.cfg.expR, hitZoneN: d.cfg.hitZoneN || null, hfov: d.cfg.hfov },
        frames: frames.map((f) => ({ t: f.t, pres: f.pres ?? null, post: (m.frames || d.post || []).includes(f) })),
        result: m.ok
          ? { ok: true, ballSpeed: m.ballSpeed, vla: m.vla, conf: m.confidence, satFix: m.satFix || null, mmPerPx: m.mmPerPx, det: (m.detections || []).map((q) => ({ x: q.x, y: q.y, t: q.t, fi: q.fi, m: q.massRatio, minor: q.minor, major: q.major })) }
          : { ok: false, code: m.code || '', reason: m.reason || '', det: (m.detections || []).map((q) => ({ x: q.x, y: q.y, t: q.t, fi: q.fi, m: q.massRatio })) },
      };
      await tx('readwrite', (s) => s.put({ id: meta.id, meta, blobs }));
      // quedarse con los últimos MAX
      const keys = await tx('readonly', (s) => s.getAllKeys());
      if (keys.length > MAX) await tx('readwrite', (s) => { for (const k of keys.slice(0, keys.length - MAX)) s.delete(k); });
    } catch (e) { console.warn('grabación', e); }
    finally { this.busy = false; }
  },
  async count() { try { return (await tx('readonly', (s) => s.count())) || 0; } catch { return 0; } },
  async clear() { try { await tx('readwrite', (s) => s.clear()); } catch {} },
  async exportFile() {
    const all = await tx('readonly', (s) => s.getAll());
    if (!all.length) return null;
    const head = { v: 1, app: 'CARRY', ua: navigator.userAgent, shots: all.map((x) => ({ meta: x.meta, sizes: x.blobs.map((b) => b.size) })) };
    const hb = new TextEncoder().encode(JSON.stringify(head));
    const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, hb.length, true);
    const parts = [new TextEncoder().encode('CARRYREC1'), len, hb];
    for (const x of all) parts.push(...x.blobs);
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    return new File(parts, `carry-golpes-${stamp}.carryrec`, { type: 'application/octet-stream' });
  },
  async share() {
    const file = await this.exportFile();
    if (!file) return 'empty';
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Golpes grabados CARRY' }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancel'; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    return 'downloaded';
  },
};

// Lectura de un .carryrec (para la herramienta de repetición)
export async function parseRec(buf) {
  const u8 = new Uint8Array(buf);
  const magic = new TextDecoder().decode(u8.slice(0, 9));
  if (magic !== 'CARRYREC1') throw new Error('No es un archivo .carryrec');
  const hl = new DataView(buf, 9, 4).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(u8.slice(13, 13 + hl)));
  let off = 13 + hl;
  for (const s of head.shots) {
    s.blobs = s.sizes.map((n) => { const b = new Blob([u8.slice(off, off + n)], { type: 'image/jpeg' }); off += n; return b; });
  }
  return head;
}
