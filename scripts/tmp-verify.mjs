import fs from 'node:fs';
import sharp from 'sharp';
const MAP=JSON.parse(fs.readFileSync('/tmp/ayah-map.json','utf8')).pages;
const DS=4;
const res=[];
for(let n=1;n<=604;n++){
  const {data,info}=await sharp(`public/quran/pages/${n}.webp`).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const W=info.width,H=info.height,ch=info.channels;
  const w=Math.floor(W/DS), h=Math.floor(H/DS);
  // summed area table of ink
  const sat=new Float64Array((w+1)*(h+1));
  for(let y=0;y<h;y++){
    let rowsum=0;
    for(let x=0;x<w;x++){
      // ink in this DS block
      let c=0;
      for(let dy=0;dy<DS;dy++){const off=((y*DS+dy)*W)*ch;
        for(let dx=0;dx<DS;dx++) if(data[off+(x*DS+dx)*ch+3]>12) c++;}
      rowsum+=c;
      sat[(y+1)*(w+1)+(x+1)]=sat[y*(w+1)+(x+1)]+rowsum;
    }
  }
  const area=(x0,y0,x1,y1)=>{
    x0=Math.max(0,Math.min(w-1,Math.round(x0/DS))); x1=Math.max(0,Math.min(w,Math.round(x1/DS)));
    y0=Math.max(0,Math.min(h-1,Math.round(y0/DS))); y1=Math.max(0,Math.min(h,Math.round(y1/DS)));
    if(x1<=x0||y1<=y0) return 0;
    return sat[y1*(w+1)+x1]-sat[y0*(w+1)+x1]-sat[y1*(w+1)+x0]+sat[y0*(w+1)+x0];
  };
  const rects=[];
  for(const a of MAP[n]) for(const r of a.r) rects.push({r,s:a.s,a:a.a});
  const score=(dy)=>{
    let s=0;
    for(const q of rects) s+=area(q.r[0]*W,q.r[1]*H+dy,q.r[2]*W,q.r[3]*H+dy);
    return s;
  };
  const base=score(0);
  let best={dy:0,s:base};
  for(let dy=-80;dy<=80;dy+=2){const s=score(dy); if(s>best.s)best={dy,s};}
  // per-rect best dy
  const offs=[];
  for(const q of rects){
    let b={dy:0,s:-1};
    for(let dy=-70;dy<=70;dy+=5){
      const s=area(q.r[0]*W,q.r[1]*H+dy,q.r[2]*W,q.r[3]*H+dy);
      if(s>b.s)b={dy,s};
    }
    offs.push(b.dy);
  }
  offs.sort((a,b)=>a-b);
  res.push({n,dy:best.dy,gain:base?+(best.s/base).toFixed(3):0,medOff:offs[Math.floor(offs.length/2)],p90:offs[Math.floor(offs.length*0.9)],rects:rects.length});
}
fs.writeFileSync('/tmp/verify.json',JSON.stringify(res));
const dys=res.map(r=>r.dy).sort((a,b)=>a-b);
const med=v=>v[Math.floor(v.length/2)];
console.log('global dy median',med(dys),'p5',dys[Math.floor(dys.length*0.05)],'p95',dys[Math.floor(dys.length*0.95)]);
const bad=res.filter(r=>Math.abs(r.dy)>24);
console.log('pages with |dy|>24:',bad.length, JSON.stringify(bad.slice(0,20).map(r=>[r.n,r.dy])));
const gainS=res.map(r=>r.gain).sort((a,b)=>a-b);
console.log('gain median',med(gainS),'p10',gainS[Math.floor(gainS.length*0.1)]);
const mo=res.map(r=>Math.abs(r.medOff)).sort((a,b)=>a-b);
console.log('per-rect |median offset| median',med(mo),'p90',mo[Math.floor(mo.length*0.9)]);
console.log('sample',JSON.stringify(res.slice(0,6)));
