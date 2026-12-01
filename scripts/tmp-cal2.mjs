import fs from 'node:fs';
const P=JSON.parse(fs.readFileSync('/tmp/geom.json','utf8'));
const B=JSON.parse(fs.readFileSync('/tmp/bands.json','utf8'));
const F=JSON.parse(fs.readFileSync('/tmp/fit.json','utf8'));
const fitX=new Map(F.map(f=>[f.n,f.x]));
const byN=new Map(B.map(b=>[b.n,b]));

function polyBands(rects){
  const ys=new Set();
  for(const r of rects){ys.add(+r[1].toFixed(2));ys.add(+r[3].toFixed(2));}
  const yb=[...ys].sort((a,b)=>a-b);
  const bands=[];
  for(let i=0;i+1<yb.length;i++)bands.push({y0:yb[i],y1:yb[i+1],c:(yb[i]+yb[i+1])/2});
  return bands;
}
// pass 1: exact-match pages -> LSQ slope
const slopes=[]; const resid=[];
for(const p of P){
  const b=byN.get(p.n); const W=b.W;
  const ib=b.bands.filter(x=>!((x.y1-x.y0)>125 && (x.x1-x.x0)>0.85*W));
  const rects=[];for(const e of p.entries)for(const r of e.rs)rects.push(r);
  const pb=polyBands(rects);
  if(ib.length!==pb.length||pb.length<8) continue;
  const xs=pb.map(q=>q.c), ys=ib.map(q=>(q.y0+q.y1)/2);
  const n=xs.length; const mx=xs.reduce((a,c)=>a+c,0)/n, my=ys.reduce((a,c)=>a+c,0)/n;
  let num=0,den=0; for(let i=0;i<n;i++){num+=(xs[i]-mx)*(ys[i]-my);den+=(xs[i]-mx)**2;}
  const a=num/den, t=my-a*mx;
  slopes.push(a);
  for(let i=0;i<n;i++) resid.push(Math.abs(ys[i]-(a*xs[i]+t)));
}
slopes.sort((a,b)=>a-b);
const medA=slopes[Math.floor(slopes.length/2)];
resid.sort((a,b)=>a-b);
console.log('slope median',medA.toFixed(4),'p10',slopes[Math.floor(slopes.length*0.1)].toFixed(3),'p90',slopes[Math.floor(slopes.length*0.9)].toFixed(3),'n',slopes.length);
console.log('resid median',resid[Math.floor(resid.length/2)].toFixed(1),'p90',resid[Math.floor(resid.length*0.9)].toFixed(1),'p99',resid[Math.floor(resid.length*0.99)].toFixed(1),'max',resid[resid.length-1].toFixed(1));

// pass 2: build calibration for all pages
const calib={};
for(const p of P){
  const b=byN.get(p.n); const W=b.W;
  const ibAll=b.bands;
  const ib=ibAll.filter(x=>!((x.y1-x.y0)>125 && (x.x1-x.x0)>0.85*W));
  const rects=[];for(const e of p.entries)for(const r of e.rs)rects.push(r);
  const pb=polyBands(rects);
  let a=medA, t;
  if(ib.length===pb.length&&pb.length>=8){
    const xs=pb.map(q=>q.c), ys=ib.map(q=>(q.y0+q.y1)/2);
    const n=xs.length, mx=xs.reduce((s,c)=>s+c,0)/n, my=ys.reduce((s,c)=>s+c,0)/n;
    let num=0,den=0; for(let i=0;i<n;i++){num+=(xs[i]-mx)*(ys[i]-my);den+=(xs[i]-mx)**2;}
    a=num/den; t=my-a*mx;
  } else {
    // anchor bottom text band <-> last poly band
    const lastI=ib[ib.length-1], lastP=pb[pb.length-1];
    t=((lastI.y0+lastI.y1)/2)-a*lastP.c;
  }
  const fx=fitX.get(p.n);
  const sx=fx.a, tx=fx.t;
  const ayahs=p.entries.map(e=>({s:e.surahNumber,a:e.ayahNumber,
    rs:e.rs.map(r=>[tx+r[0]*sx, t+a*r[1], tx+r[2]*sx, t+a*r[3]])}));
  calib[p.n]={sx:+sx.toFixed(4),tx:+tx.toFixed(2),sy:+a.toFixed(4),ty:+t.toFixed(2),ayahs};
}
fs.writeFileSync('/tmp/calib2.json',JSON.stringify(calib));
console.log('pages',Object.keys(calib).length);
console.log('p3',JSON.stringify(calib[3].ayahs.slice(0,3)));
