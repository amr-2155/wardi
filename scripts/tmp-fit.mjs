import fs from 'node:fs';
import sharp from 'sharp';
const P=JSON.parse(fs.readFileSync('/tmp/geom.json','utf8'));

function profiles(rects, W, H, step){
  const ny=Math.ceil(H/step), nx=Math.ceil(W/step);
  const py=new Float64Array(ny), px=new Float64Array(nx);
  for(const r of rects){
    const w=r[2]-r[0], h=r[3]-r[1];
    const y0=Math.max(0,Math.floor(r[1]/step)), y1=Math.min(ny,Math.ceil(r[3]/step));
    for(let i=y0;i<y1;i++) py[i]+=w;
    const x0=Math.max(0,Math.floor(r[0]/step)), x1=Math.min(nx,Math.ceil(r[2]/step));
    for(let i=x0;i<x1;i++) px[i]+=h;
  }
  return {py,px,step};
}

function corr(a, b){ // Pearson on equal-length arrays
  const n=a.length; let sa=0,sb=0,va=0,vb=0,cab=0;
  for(let i=0;i<n;i++){sa+=a[i];sb+=b[i];}
  const ma=sa/n, mb=sb/n;
  for(let i=0;i<n;i++){const da=a[i]-ma, db=b[i]-mb; va+=da*da; vb+=db*db; cab+=da*db;}
  if(va<=0||vb<=0) return -1;
  return cab/Math.sqrt(va*vb);
}

async function imgProfiles(n, ds){
  const {data,info}=await sharp(`public/quran/pages/${n}.webp`).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const W=info.width,H=info.height,ch=info.channels;
  const ny=Math.floor(H/ds), nx=Math.floor(W/ds);
  const ry=new Float64Array(ny), cx=new Float64Array(nx);
  for(let y=0;y<H;y++){
    const off=y*W*ch, yy=Math.floor(y/ds);
    for(let x=0;x<W;x++) if(data[off+x*ch+3]>12){ ry[yy]++; cx[Math.floor(x/ds)]++; }
  }
  return {ry,cx,W,H};
}

function sample(prof, srcStep, dstStep, s, t, outLen, offset=0){
  // value at image coordinate = prof[ (coord - t)/s / srcStep ]
  const out=new Float64Array(outLen);
  for(let i=0;i<outLen;i++){
    const coord=(i+offset)*dstStep;
    const v=(coord-t)/s;
    const idx=v/srcStep;
    const i0=Math.floor(idx), f=idx-i0;
    if(i0<0||i0+1>=prof.length){out[i]=0;continue;}
    out[i]=prof[i0]*(1-f)+prof[i0+1]*f;
  }
  return out;
}

function search(prof, srcStep, img, dstStep, aRange, tRange, aSteps, tSteps){
  let best={score:-2};
  for(const a of aRange) for(const t of tRange){
    const cand=sample(prof,srcStep,dstStep,a,t,img.length);
    const c=corr(cand,img);
    if(c>best.score) best={score:c,a,t};
  }
  return best;
}

function range(lo,hi,steps){const o=[];for(let i=0;i<=steps;i++)o.push(lo+(hi-lo)*i/steps);return o;}

const out=[];
const t0=Date.now();
for(const p of P){
  const rects=[]; for(const e of p.entries) for(const r of e.rs) rects.push(r);
  const pr=profiles(rects, 350, 555, 0.5);
  const img=await imgProfiles(p.n, 4);
  // y: coarse then fine
  const c1=search(pr.py,0.5,img.ry,4,range(3.35,3.85,20),range(-10,90,50),0,0);
  const c2=search(pr.py,0.5,img.ry,4,range(c1.a-0.03,c1.a+0.03,12),range(c1.t-4,c1.t+4,16),0,0);
  // x
  const c3=search(pr.px,0.5,img.cx,4,range(2.9,3.7,16),range(-40,180,55),0,0);
  const c4=search(pr.px,0.5,img.cx,4,range(c3.a-0.04,c3.a+0.04,16),range(c3.t-6,c3.t+6,24),0,0);
  out.push({n:p.n, ay:p.n, y:{a:c2.a,t:c2.t,s:c2.score}, x:{a:c4.a,t:c4.t,s:c4.score}});
  if(p.n%100===0) process.stderr.write(p.n+' '+((Date.now()-t0)/1000).toFixed(0)+'s\n');
}
fs.writeFileSync('/tmp/fit.json',JSON.stringify(out));
const ys=out.map(o=>o.y), xs=out.map(o=>o.x);
const med=v=>{const s=[...v].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
console.log('y a median',med(ys.map(o=>o.a)).toFixed(3),'range',Math.min(...ys.map(o=>o.a)).toFixed(2),Math.max(...ys.map(o=>o.a)).toFixed(2));
console.log('y t median',med(ys.map(o=>o.t)).toFixed(1),'range',Math.min(...ys.map(o=>o.t)).toFixed(1),Math.max(...ys.map(o=>o.t)).toFixed(1));
console.log('x a median',med(xs.map(o=>o.a)).toFixed(3),'range',Math.min(...xs.map(o=>o.a)).toFixed(2),Math.max(...xs.map(o=>o.a)).toFixed(2));
console.log('x t median',med(xs.map(o=>o.t)).toFixed(1),'range',Math.min(...xs.map(o=>o.t)).toFixed(1),Math.max(...xs.map(o=>o.t)).toFixed(1));
console.log('y score median',med(ys.map(o=>o.s)).toFixed(3),'min',Math.min(...ys.map(o=>o.s)).toFixed(3));
console.log('x score median',med(xs.map(o=>o.s)).toFixed(3),'min',Math.min(...xs.map(o=>o.s)).toFixed(3));
console.log('sample', JSON.stringify(out.slice(0,4)));
const lowY=out.filter(o=>o.y.s<0.5).map(o=>[o.n,+o.y.s.toFixed(2)]);
console.log('low y score pages',JSON.stringify(lowY.slice(0,20)),'count',lowY.length);
const lowX=out.filter(o=>o.x.s<0.5).map(o=>[o.n,+o.x.s.toFixed(2)]);
console.log('low x score pages',JSON.stringify(lowX.slice(0,20)),'count',lowX.length);
