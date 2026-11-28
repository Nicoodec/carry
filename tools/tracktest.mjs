import { ShotDetector } from '../js/tracker.js';
const W=960,H=540;
function frame(t, ball, blur, club){
  const L=new Uint8Array(W*H);
  for(let i=0;i<W*H;i++){ const y=(i/W)|0; L[i]= (y>300? 70:120) + ((i*2654435761>>>24)&15); }
  // golfer body (moving dark blob)
  const gx=180+Math.sin(t*20)*30; for(let y=100;y<380;y++)for(let x=gx-40;x<gx+40;x++) L[y*W+(x|0)]=40;
  if(club){ for(let y=club.y-5;y<club.y+5;y++)for(let x=club.x-12;x<club.x+12;x++) L[y*W+x]=30; }
  if(ball){ const r=8; const steps=Math.max(1,Math.round(blur/2));
    for(let s=0;s<steps;s++){ const bx=ball.x+(blur*(s/steps-0.5))*ball.ux, by=ball.y+(blur*(s/steps-0.5))*ball.uy;
      for(let y=Math.floor(by-r);y<=by+r;y++)for(let x=Math.floor(bx-r);x<=bx+r;x++){ if(x<0||y<0||x>=W||y>=H)continue; if((x-bx)**2+(y-by)**2<=r*r) L[y*W+x]=Math.max(L[y*W+x],235);} } }
  return {w:W,h:H,luma:L,t};
}
// ball r=8px → mm/px = 21.335/8 = 2.667mm/px. Ball 60 m/s at 14° → px/s = 60000/2.667=22497 px/s
for (const [speed, ang, fps] of [[60,14,60],[45,22,60],[30,30,60],[70,10,120]]) {
const d=new ShotDetector({targetDir:'right'});
const bx=260, by=420, dt=1/fps; const tImp=1.0+dt*0.37;
const pxs=speed*1000/2.667; const ux=Math.cos(ang*Math.PI/180), uy=-Math.sin(ang*Math.PI/180);
let out=null; const events=[];
for(let i=0;i<300;i++){ const t=i*dt; let ball={x:bx,y:by,ux,uy}, blur=0, club=null;
  if(t>tImp){ const s=(t-tImp)*pxs; ball={x:bx+ux*s,y:by+uy*s,ux,uy}; blur=pxs*(1/2000); if(ball.x>W+20) ball=null; club={x:Math.min(W-20,bx+((t-tImp)*pxs*0.7)|0), y:by+4}; }
  const r=d.push(frame(t,ball,blur,club)); if(r.event==='shot'||r.event==='miss'){out=r;break;} if(r.event) events.push(r.event+'@'+i);
}
const s=out?.shot; console.log(events.join(','),'real',speed,ang,'fps',fps,'=>', s&&s.ok? `${s.ballSpeed.toFixed(1)} m/s ${s.vla.toFixed(1)}° det=${s.detections.length} conf=${s.confidence.toFixed(2)}`: JSON.stringify(out?.event, s?.reason));
}
