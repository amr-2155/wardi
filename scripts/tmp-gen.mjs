import fs from 'node:fs';
import sharp from 'sharp';
const P=JSON.parse(fs.readFileSync('/tmp/geom.json','utf8'));
const B=JSON.parse(fs.readFileSync('/tmp/bands.json','utf8'));
const byN=new Map(B.map(b=>[b.n,b]));
const PAGE_W=1280, PAGE_H=2071;

const out={pages:{}}; const diag=[];
for(const p of P){
  const b=byN.get(p.n), W=b.W;
  const ibAll=b.bands;
  const ib=ibAll.filter(x=>!((x.y1-x.y0)>125 && (x.x1-x.x0)>0.85*W));
  const rects=[]; for(const e of p.entries) for(const r of e.rs) rects.push(r);
  let px0=Infinity,py0=Infinity,px1=-Infinity,py1=-Infinity;
  for(const r of rects){px0=Math.min(px0,r[0]);py0=Math.min(py0,r[1]);px1=Math.max(px1,r[2]);py1=Math.max(py1,r[3]);}
  const iy0=ib[0].y0, iy1=ib[ib.length-1].y1;
  const sy=(iy1-iy0)/(py1-py0), ty=iy0-py0*sy;
  const widest=ib.reduce((a,c)=>((c.x1-c.x0)>(a.x1-a.x0)?c:a), ib[0]);
  const sx=(widest.x1-widest.x0)/(px1-px0), tx=widest.x0-px0*sx;
  diag.push({n:p.n,sx:+sx.toFixed(3),tx:+tx.toFixed(1),sy:+sy.toFixed(3),ty:+ty.toFixed(1),bands:ib.length});
  const ayahs=p.entries.map(e=>({s:e.s,a:e.a,
    r:e.rs.filter(r=>(r[3]-r[1])>=2.5).map(r=>[
      +((tx+r[0]*sx)/PAGE_W).toFixed(4), +((ty+r[1]*sy)/PAGE_H).toFixed(4),
      +((tx+r[2]*sx)/PAGE_W).toFixed(4), +((ty+r[3]*sy)/PAGE_H).toFixed(4)
    ])}));
  out.pages[p.n]=ayahs;
}
fs.writeFileSync('/tmp/ayah-map.json',JSON.stringify(out));
fs.writeFileSync('/tmp/diag.json',JSON.stringify(diag));
const med=v=>{const s=[...v].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
console.log('sy median',med(diag.map(d=>d.sy)),'sx median',med(diag.map(d=>d.sx)),'ty median',med(diag.map(d=>d.ty)),'tx median',med(diag.map(d=>d.tx)));
const sizes=fs.statSync('/tmp/ayah-map.json').size; console.log('map bytes',sizes);

// overlays
const pages=[1,2,604,517];
for(const n of pages){
  const ay=out.pages[n];
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${PAGE_H}">`;
  const colors=['#e11','#06c','#0a0','#a0a','#c60'];
  ay.forEach((a,i)=>{
    a.r.forEach(([x0,y0,x1,y1])=>{
      svg+=`<rect x="${x0*PAGE_W}" y="${y0*PAGE_H}" width="${(x1-x0)*PAGE_W}" height="${(y1-y0)*PAGE_H}" fill="none" stroke="${colors[i%5]}" stroke-width="3"/>`;
    });
    const [x0,y0]=a.r[0];
    svg+=`<text x="${x0*PAGE_W+6}" y="${y0*PAGE_H+34}" font-size="34" fill="${colors[i%5]}" font-family="sans-serif">${a.s}:${a.a}</text>`;
  });
  svg+='</svg>';
  await sharp(`public/quran/pages/${n}.webp`).flatten({background:'#fff'})
    .composite([{input:Buffer.from(svg),top:0,left:0}]).png().toFile(`/downloads/ov-${n}.png`);
}
console.log('overlays written');
