// ─────────────────────────────────────────────────────────────
//  CARRY · Sonido sintetizado (Web Audio) y voz
// ─────────────────────────────────────────────────────────────
let ac = null, master = null, noiseBuf = null;
let enabled = true;

export function setSoundEnabled(v) { enabled = v; }

let speechUnlocked = false;
export function unlockAudio() {
  // iOS pausa la voz al bloquear la pantalla o cambiar de app: reanudarla en cada toque
  if (window.speechSynthesis) { try { if (speechSynthesis.paused) speechSynthesis.resume(); unstick(); } catch {} }
  // iOS solo deja hablar tras un toque: una frase vacía dentro del toque desbloquea la voz
  if (!speechUnlocked && window.speechSynthesis) {
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); speechUnlocked = true; } catch {}
  }
  if (ac) { if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination);
    const len = ac.sampleRate * 2;
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  } catch { ac = null; }
}

function noise(t, dur, { type = 'bandpass', f = 2000, q = 1, gain = 0.5, attack = 0.001, decay } = {}) {
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const flt = ac.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (decay || dur));
  src.connect(flt); flt.connect(g); g.connect(master);
  src.start(t, Math.random()); src.stop(t + dur + 0.05);
  return { flt, g };
}
function tone(t, f, dur, gain = 0.2, type = 'sine', f2) {
  const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

// Impacto del palo
export function sfxStrike(kind = 'iron', quality = 1) {
  if (!enabled || !ac) return;
  const t = ac.currentTime + 0.01;
  if (kind === 'putter') {
    tone(t, 1900, 0.06, 0.12, 'triangle'); noise(t, 0.05, { f: 3500, q: 2, gain: 0.25 });
    return;
  }
  if (kind === 'wood') {
    // "tink" metálico del titanio
    noise(t, 0.09, { f: 4200, q: 0.8, gain: 0.9 * quality });
    tone(t, 2300, 0.18, 0.14, 'triangle'); tone(t, 3650, 0.12, 0.07, 'sine'); tone(t, 5100, 0.08, 0.04, 'sine');
    noise(t, 0.25, { type: 'lowpass', f: 600, gain: 0.25 });
  } else {
    // hierro: "crack" seco + chasquido de hierba
    noise(t, 0.05, { f: 2800, q: 1.4, gain: 1.0 * quality });
    noise(t, 0.12, { type: 'lowpass', f: 900, gain: 0.45 });
    tone(t, 1250, 0.05, 0.08, 'square');
    noise(t + 0.012, 0.18, { type: 'highpass', f: 5000, gain: 0.18, decay: 0.16 }); // divot
  }
}
export function sfxLand(surf) {
  if (!enabled || !ac) return;
  const t = ac.currentTime + 0.01;
  if (surf === 'water') { noise(t, 0.6, { type: 'lowpass', f: 1400, gain: 0.5, attack: 0.01, decay: 0.55 }); noise(t + 0.05, 0.4, { f: 600, gain: 0.3 }); return; }
  if (surf === 'bunker') { noise(t, 0.2, { type: 'lowpass', f: 1800, gain: 0.35 }); return; }
  noise(t, 0.08, { type: 'lowpass', f: 700, gain: 0.25 });
}
export function sfxCup() {
  if (!enabled || !ac) return;
  const t = ac.currentTime + 0.02;
  for (let i = 0; i < 4; i++) { tone(t + i * 0.07 + Math.random() * 0.02, 900 + Math.random() * 400, 0.06, 0.15 / (i + 1), 'triangle'); noise(t + i * 0.07, 0.04, { f: 2500, gain: 0.2 / (i + 1) }); }
}
export function sfxTree() {
  if (!enabled || !ac) return;
  const t = ac.currentTime + 0.01;
  tone(t, 320, 0.08, 0.25, 'triangle', 180); noise(t, 0.3, { f: 2500, q: 0.5, gain: 0.25, decay: 0.3 });
}
export function sfxUI() {
  if (!enabled || !ac) return;
  tone(ac.currentTime + 0.005, 1400, 0.04, 0.06, 'sine');
}
export function sfxCheer(level = 1) {
  if (!enabled || !ac) return;
  const t = ac.currentTime + 0.05;
  const dur = 1.6 + level * 0.8;
  noise(t, dur, { f: 1100, q: 0.4, gain: 0.25 * level, attack: 0.25, decay: dur });
  noise(t, dur, { f: 2600, q: 0.6, gain: 0.12 * level, attack: 0.3, decay: dur * 0.9 });
}

// Ambiente: pájaros ocasionales
let ambTimer = null;
export function ambience(on, theme = 'parkland') {
  clearTimeout(ambTimer);
  if (!on) return;
  const chirp = () => {
    if (enabled && ac) {
      const t = ac.currentTime + 0.02;
      const base = theme === 'links' ? 1800 : 2800 + Math.random() * 1400;
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) tone(t + i * 0.11, base * (1 + Math.random() * 0.2), 0.08, 0.025, 'sine', base * 1.5);
      if (theme === 'links') noise(t, 2.5, { type: 'lowpass', f: 400, gain: 0.05, attack: 0.8, decay: 2.5 });
    }
    ambTimer = setTimeout(chirp, 3500 + Math.random() * 9000);
  };
  ambTimer = setTimeout(chirp, 2000);
}

// ── Voz ──
let voiceOn = true, esVoice = null;
export function setVoice(v) { voiceOn = v; }
function pickVoice() {
  if (esVoice || !window.speechSynthesis) return esVoice;
  const vs = speechSynthesis.getVoices();
  esVoice = vs.find((v) => /es[-_]ES/i.test(v.lang) && /Mónica|Monica|Jorge|Marisol|Siri/i.test(v.name)) || vs.find((v) => /es[-_]ES/i.test(v.lang)) || vs.find((v) => /^es/i.test(v.lang)) || null;
  return esVoice;
}
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => { esVoice = null; pickVoice(); };
// iOS a veces deja la voz "hablando" para siempre sin sonar (tras una interrupción): entonces
// ningún aviso se dice nunca. Si una frase lleva demasiado, se cancela y la voz vuelve a funcionar.
let speakT = 0, speakLen = 0;
function unstick() {
  if (!window.speechSynthesis) return;
  const busy = speechSynthesis.speaking || speechSynthesis.pending;
  if (!busy) { speakT = 0; return; }
  const limit = 2500 + speakLen * 110; // margen generoso según la longitud de la frase
  if (speakT && performance.now() - speakT > limit) { try { speechSynthesis.cancel(); } catch {} speakT = 0; }
}
// interrupt=false: no corta una frase en curso (los avisos esperan a que acabe)
export function say(text, { interrupt = true } = {}) {
  if (!voiceOn || !window.speechSynthesis) return false;
  unstick();
  if (!interrupt && (speechSynthesis.speaking || speechSynthesis.pending)) return false;
  try {
    if (interrupt) speechSynthesis.cancel();
    if (speechSynthesis.paused) speechSynthesis.resume();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-ES'; u.rate = 1.05; u.pitch = 1;
    const v = pickVoice(); if (v) u.voice = v;
    u.onend = u.onerror = () => { speakT = 0; };
    speakT = performance.now(); speakLen = text.length;
    speechSynthesis.speak(u);
    return true;
  } catch { return false; }
}
export const isSpeaking = () => { unstick(); return !!(window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)); };
// al volver a la app: reanudar la voz
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden && window.speechSynthesis) { try { speechSynthesis.cancel(); speechSynthesis.resume(); } catch {} speakT = 0; } });

// Pitido corto (bola lista): usa el mismo contexto de audio desbloqueado
export function sfxBeep() {
  if (!ac) return;
  if (ac.state !== 'running') ac.resume();
  const t = ac.currentTime + 0.01;
  const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = 1320; o.type = 'sine';
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.2);
}
