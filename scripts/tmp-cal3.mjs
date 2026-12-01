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
  for(let i=0;i+1<yb.length;i++)bands.push({y0:yb[i],y1:yb[i+1],c:(yb[i]+yb[i+1])/2,h:yb[i+1]-yb[i]});
  const hs=bands.map(b=>b.h).sort((a,b)=>a-b);
  const med=hs[Math.floor(hs.length/2)];
  for(const b of bands) b.merged = b.h > 1.55*med;
  return bands;
}
function ransac(pcs, ics){
  let best={score:-1,a:3.6,t:0,inl:[]};
  for(let ai=0;ai<=50;ai++){
    const a=3.40+ai*0.01;
    for(let ti=0;ti<=75;ti++){
      const t=-30+ti*2;
      let score=0; const inl=[];
      for(const pc of pcs){
        const y=a*pc+t;
        let dmin=1e9,bi=-1;
        for(let i=0;i<ics.length;i++){const d=Math.abs(ics[i]-y); if(d<dmin){dmin=d;bi=i;}}
        if(dmin<20){score+=1-dmin/20; inl.push([pc,ics[bi],dmin]);}
      }
      if(score>best.score) best={score,a,t,inl};
    }
  }
  // refine: LSQ on inliers
  if(best.inl.length>=2){
    const n=best.inl.length;
    const mx=best.inl.reduce((s,q)=>s+q[0],0)/n, my=best.inl.reduce((s,q)=>s+q[1],0)/n;
    let num=0,den=0; for(const q of best.inl){num+=(q[0]-mx)*(q[1]-my);den+=(q[0]-mx)**2;}
    if(den>0){const a=num/den; best={...best,a,t:my-a*mx};}
  }
  return best;
}

const calib={}; const stats=[];
for(const p of P){
  const b=byN.get(p.n); const W=b.W;
  const ib=b.bands.filter(x=>!((x.y1-x.y0)>125 && (x.x1-x.x0)>0.85*W));
  const ics=ib.map(q=>(q.y0+q.y1)/2);
  const rects=[];for(const e of p.entries)for(const r of e.rs)rects.push(r);
  const pb=polyBands(rects);
  const pcs=pb.filter(q=>!q.merged).map(q=>q.c);
  const fit=ransac(pcs,ics);
  const fx=fitX.get(p.n);
  const a=fit.a, t=fit.t;
  stats.push({n:p.n,a,t,inl:fit.inl.length,tot:pcs.length,maxd:fit.inl.length?Math.max(...fit.inl.map(q=>q[2])):99});
  const ayahs=p.entries.map(e=>({s:e.surahNumber,a:e.ayahNumber,
    rs:e.rs.map(r=>[fx.t+r[0]*fx.a, t+a*r[1], fx.t+r[2]*fx.a, t+a*r[3]])}));
  calib[p.n]={sx:+fx.a.toFixed(4),tx:+fx.t.toFixed(2),sy:+a.toFixed(4),ty:+t.toFixed(2),ayahs};
}
fs.writeFileSync('/tmp/calib3.json',JSON.stringify(calib));
fs.writeFileSync('/tmp/stats3.json',JSON.stringify(stats));
const as=stats.map(s=>s.a).sort((x,y)=>x-y);
const med=v=>v[Math.floor(v.length/2)];
console.log('a median',med(as).toFixed(3),'p5',as[Math.floor(as.length*0.05)].toFixed(3),'p95',as[Math.floor(as.length*0.95)].toFixed(3));
const ts=stats.map(s=>s.t).sort((x,y)=>x-y);
console.log('t median',med(ts).toFixed(1),'p5',ts[Math.floor(ts.length*0.05)].toFixed(1),'p95',ts[Math.floor(ts.length*0.95)].toFixed(1));
const weak=stats.filter(s=>s.inl<Math.max(3,s.tot*0.5));
console.log('weak-fit pages',weak.length,JSON.stringify(weak.slice(0,12).map(s=>[s.n,s.inl,s.tot])));
console.log('p3',JSON.stringify(calib[3].ayahs.slice(0,2)),calib[3].sy,calib[3].ty);
console.log('p100',JSON.stringify(calib[100].ayahs.slice(0,1)));
