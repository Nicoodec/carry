import zlib from 'node:zlib'; import fs from 'node:fs';
function png(N){
  const px=Buffer.alloc(N*N*4);
  const S=N/512;
  const set=(x,y,r,g,b,a=1)=>{ if(x<0||y<0||x>=N||y>=N)return; const i=(y*N+x)*4; const ia=1-a; px[i]=px[i]*ia+r*a; px[i+1]=px[i+1]*ia+g*a; px[i+2]=px[i+2]*ia+b*a; px[i+3]=255; };
  // fondo degradado
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){ const t=y/N; set(x,y, 20*(1-t)+5*t, 38*(1-t)+8*t, 27*(1-t)+7*t); }
  // trazador (curva cuadrática)
  const P0=[70,430],P1=[190,60],P2=[372,168];
  for(let k=0;k<=2000;k++){ const t=k/2000; const x=(1-t)**2*P0[0]+2*(1-t)*t*P1[0]+t*t*P2[0], y=(1-t)**2*P0[1]+2*(1-t)*t*P1[1]+t*t*P2[1];
    const rr=13*S; for(let dy=-rr;dy<=rr;dy++)for(let dx=-rr;dx<=rr;dx++){ if(dx*dx+dy*dy>rr*rr)continue; set(Math.round(x*S+dx),Math.round(y*S+dy),255,90+40*t,31+30*t,0.25+0.75*t);} }
  // bola
  const cx=372*S,cy=176*S,R=74*S;
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){ const d=Math.hypot(x-cx,y-cy); if(d>R+1)continue; const a=Math.min(1,R+1-d);
    const l=Math.hypot(x-(cx-0.25*R),y-(cy-0.35*R))/(R*1.6); const v=255*(1-0.45*Math.min(1,l)); set(x,y,v,v+3,v+1,a);
  }
  for(const [x,y] of [[350,150],[378,140],[404,156],[340,178],[368,170],[396,184],[356,204],[384,212],[412,206]]){ for(let dy=-8*S;dy<=8*S;dy++)for(let dx=-8*S;dx<=8*S;dx++){ if(dx*dx+dy*dy>64*S*S)continue; const X=Math.round(x*S+dx),Y=Math.round(y*S+dy); const i=(Y*N+X)*4; px[i]*=0.9;px[i+1]*=0.9;px[i+2]*=0.9; } }
  for(let y=440*S;y<450*S;y++)for(let x=60*S;x<452*S;x++) set(Math.round(x),Math.round(y),61,220,132,0.8);
  const raw=Buffer.alloc((N*4+1)*N); for(let y=0;y<N;y++){ raw[y*(N*4+1)]=0; px.copy(raw,y*(N*4+1)+1,y*N*4,(y+1)*N*4); }
  const crc=(b)=>{ let c=~0; for(const x of b){ c^=x; for(let k=0;k<8;k++) c=(c>>>1)^(0xEDB88320&-(c&1)); } return ~c>>>0; };
  const chunk=(t,d)=>{ const l=Buffer.alloc(4); l.writeUInt32BE(d.length); const td=Buffer.concat([Buffer.from(t),d]); const c=Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l,td,c]); };
  const ih=Buffer.alloc(13); ih.writeUInt32BE(N,0); ih.writeUInt32BE(N,4); ih[8]=8; ih[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ih),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
fs.writeFileSync('icons/icon-180.png',png(180)); fs.writeFileSync('icons/icon-512.png',png(512)); console.log('ok');
