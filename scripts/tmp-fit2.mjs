import fs from 'node:fs';
import sharp from 'sharp';
const P=JSON.parse(fs.readFileSync('/tmp/geom.json','utf8'));

function polyYProfile(rects, step){
  const ys=new Set();
  for(const r of rects){ys.add(+r[1].toFixed(2));ys.add(+r[3].toFixed(2));}
  const yb=[...ys].sort((a,b)=>a-b);
  const H=Math.ceil(yb[yb.length-1]/step)+2;
  const prof=new Float64Array(H);
  for(let i=0;i+1<yb.length;i++){
    const y0=yb[i],y1=yb[i+1];
    if(y1-y0<8) continue;
    const c=(y0+y1)/2, sig=Math.max(4,(y1-y0)*0.28);
    let cov=0;
    for(const r of rects) if(r[1]<y1-0.01&&r[3]>y0+0.01) cov+=r[2]-r[0];
    const i0=Math.max(0,Math.floor((c-3*sig)/step)), i1=Math.min(H-1,Math.ceil((c+3*sig)/step));
    for(let k=i0;k<=i1;k++){
      const y=k*step;
      prof[k]+=cov*Math.exp(-0.5*Math.pow((y-c)/sig,2));
    }
  }
  return {prof,step};
}
function corr(a,b){const n=a.length;let sa=0,sb=0,va=0,vb=0,cab=0;
  for(let i=0;i<n;i++){sa+=a[i];sb+=b[i];}
  const ma=sa/n,mb=sb/n;
  for(let i=0;i<n;i++){const da=a[i]-ma,db=b[i]-mb;va+=da*da;vb+=db*db;cab+=da*db;}
  if(va<=0||vb<=0)return -1;return cab/Math.sqrt(va*vb);}
function sample(prof,srcStep,dstStep,s,t,outLen){
  const out=new Float64Array(outLen);
  for(let i=0;i<outLen;i++){
    const coord=i*dstStep; const v=(coord-t)/s; const idx=v/srcStep;
    const i0=Math.floor(idx),f=idx-i0;
    if(i0<0||i0+1>=prof.length){out[i]=0;continue;}
    out[i]=prof[i0]*(1-f)+prof[i0+1]*f;
  }
  return out;
}
async function imgRows(n,ds){
  const {data,info}=await sharp(`public/quran/pages/${n}.webp`).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const W=info.width,H=info.height,ch=info.channels,ny=Math.floor(H/ds);
  const ry=new Float64Array(ny);
  for(let y=0;y<H;y++){const off=y*W*ch,yy=Math.floor(y/ds);
    for(let x=0;x<W;x++) if(data[off+x*ch+3]>12) ry[yy]++;}
  return ry;
}
function range(lo,hi,steps){const o=[];for(let i=0;i<=steps;i++)o.push(lo+(hi-lo)*i/steps);return o;}

const out=[];const t0=Date.now();
for(const p of P){
  const rects=[];for(const e of p.entries)for(const r of e.rs)rects.push(r);
  const {prof,step}=polyYProfile(rects,0.5);
  const ry=await imgRows(p.n,4);
  let best={score:-2};
  for(const a of range(3.3,3.9,24)) for(const t of range(-15,100,46)){
    const c=corr(sample(prof,step,4,a,t,ry.length),ry);
    if(c>best.score)best={score:c,a,t};
  }
  for(const a of range(best.a-0.03,best.a+0.03,12)) for(const t of range(best.t-4,best.t+4,16)){
    const c=corr(sample(prof,step,4,a,t,ry.length),ry);
    if(c>best.score)best={score:c,a,t};
  }
  out.push({n:p.n,...best});
  if(p.n%100===0)process.stderr.write(p.n+' '+((Date.now()-t0)/1000).toFixed(0)+'s\n');
}
fs.writeFileSync('/tmp/fit2.json',JSON.stringify(out));
const med=v=>{const s=[...v].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
const sc=out.map(o=>o.score);
console.log('score median',med(sc).toFixed(3),'p10',[...sc].sort((a,b)=>a-b)[60].toFixed(3),'min',Math.min(...sc).toFixed(3));
console.log('a median',med(out.map(o=>o.a)).toFixed(3),'t median',med(out.map(o=>o.t)).toFixed(1));
console.log('sample',JSON.stringify(out.slice(0,5)));
console.log('low',JSON.stringify(out.filter(o=>o.score<0.4).map(o=>[o.n,+o.score.toFixed(2),o.a,o.t]).slice(0,15)));
