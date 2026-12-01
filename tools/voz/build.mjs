// Genera la voz grabada: node tools/voz/build.mjs [Voz]
// 1) Windows (voz en español offline) → WAV  2) ffmpeg: recorta silencios → MP3
// 3) Empaqueta todo en audio/voz.bin: [u32 longitud cabecera][JSON {clave:[ofs,len]}][mp3…]
import { entries } from './vocab.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const voice = process.argv[2] || 'Laura';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'carry-voz-'));
const E = entries();
const list = E.map((e, i) => `v${String(i).padStart(4, '0')}\t${/[.!?]$/.test(e.tts) || /^\d+$/.test(e.tts) ? e.tts : e.tts + '.'}`).join('\n');
fs.writeFileSync(path.join(tmp, 'list.txt'), '﻿' + list, 'utf8');
console.log(`${E.length} frases → ${tmp}`);
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tools/voz/tts.ps1'), '-ListFile', path.join(tmp, 'list.txt'), '-OutDir', tmp, '-Voice', voice], { stdio: 'inherit' });
const index = {}; const parts = []; let ofs = 0;
E.forEach((e, i) => {
  const id = `v${String(i).padStart(4, '0')}`;
  const wav = path.join(tmp, id + '.wav'), mp3 = path.join(tmp, id + '.mp3');
  // recortar el silencio de delante y de detrás, normalizar volumen, mono 22 kHz
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', wav,
    '-af', 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=22050',
    '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k', mp3]);
  const b = fs.readFileSync(mp3);
  index[e.key] = [ofs, b.length];
  parts.push(b); ofs += b.length;
});
const head = Buffer.from(JSON.stringify({ v: 1, voice, index }), 'utf8');
const len = Buffer.alloc(4); len.writeUInt32LE(head.length, 0);
fs.mkdirSync(path.join(root, 'audio'), { recursive: true });
fs.writeFileSync(path.join(root, 'audio/voz.bin'), Buffer.concat([len, head, ...parts]));
console.log(`audio/voz.bin: ${(4 + head.length + ofs) / 1024 | 0} KB, ${E.length} fragmentos`);
fs.rmSync(tmp, { recursive: true, force: true });
