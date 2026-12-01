// ─────────────────────────────────────────────────────────────
//  CARRY · Texto de la voz grabada (compartido por la app y el generador)
//  Convierte una frase en una secuencia de fragmentos grabados:
//  frases enteras cuando existen, palabras sueltas y números si no.
// ─────────────────────────────────────────────────────────────

// Normaliza: minúsculas, sin tildes, números decimales como "3 coma 5"
export function normText(s) {
  return String(s)
    .replace(/(\d+)[.,](\d+)/g, '$1 coma $2')
    .replace(/°/g, ' grados ')
    .replace(/\+/g, ' mas ')
    .replace(/[¡¿"“”«»()]/g, ' ')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/×/g, ' ');
}

// Trozos con su pausa delante: 0 nada, 1 coma, 2 punto
export function tokenize(text) {
  const out = [];
  const t = normText(text);
  let pause = 0;
  const re = /[a-zñ0-9]+|[.!?;:]|[,·—–-]/g;
  let m;
  while ((m = re.exec(t))) {
    const w = m[0];
    if (/^[.!?;:]$/.test(w)) { pause = 2; continue; }
    if (/^[,·—–-]$/.test(w)) { pause = Math.max(pause, 1); continue; }
    out.push({ w, pause });
    pause = 0;
  }
  return out;
}

const MAXN = 18;
// Empareja la frase con el vocabulario (frases más largas primero).
// dict: Set/obj de claves → devuelve [{key, pause}] o null si falta algo
export function plan(text, has) {
  const tk = tokenize(text);
  const seq = [];
  let i = 0;
  while (i < tk.length) {
    let found = null;
    for (let L = Math.min(MAXN, tk.length - i); L >= 1; L--) {
      // una frase no puede cruzar un punto
      let ok = true;
      for (let j = 1; j < L; j++) if (tk[i + j].pause === 2) { ok = false; break; }
      if (!ok) continue;
      const key = tk.slice(i, i + L).map((x) => x.w).join(' ');
      if (has(key)) { found = { key, L }; break; }
    }
    if (!found) return null;
    seq.push({ key: found.key, pause: tk[i].pause });
    i += found.L;
  }
  return seq;
}
