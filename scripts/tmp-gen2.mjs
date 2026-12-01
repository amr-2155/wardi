import fs from 'node:fs';
import sharp from 'sharp';
const P=JSON.parse(fs.readFileSync('/tmp/geom.json','utf8'));
const B=JSON.parse(fs.readFileSync('/tmp/bands.json','utf8'));
const byN=new Map(B.map(b=>[b.n,b]));
const W_IMG=1280,H_IMG=2071;

function fitFor(p, mode, gA){
  const b=byN.get(p.n), W=b.W;
  const ib=b.bands.filter(x=>!((x.y1-x.y0)>125 && (x.x1-x.x0)>0.85*W));
  const rects=[];for(const e of p.entries)for(const r of e.rs)rects.push(r);
  let px0=Infinity,py0=Infinity,px1=-Infinity,py1=-Infinity;
  for(const r of rects){px0=Math.min(px0,r[0]);py0=Math.min(py0,r[1]);px1=Math.max(px1,r[2]);py1=Math.max(py1,r[3]);}
  const widest=ib.reduce((a,c)=>((c.x1-c.x0)>(a.x1-a.x0)?c:a), ib[0]);
  const sx=(widest.x1-widest.x0)/(px1-px0), tx=widest.x0-px0*sx;
  let sy,ty;
  if(mode==='extent'){
    sy=(ib[ib.length-1].y1-ib[0].y0)/(py1-py0); ty=ib[0].y0-py0*sy;
  } else if(mode==='bottom'){
    sy=gA; ty=ib[ib.length-1].y1-gA*py1;
  } else { // mid
    sy=gA;
    const ic=(ib[0].y0+ib[ib.length-1].y1)/2, pc=(py0+py1)/2;
    ty=ic-gA*pc;
  }
  return {sx,tx,sy,ty};
}
const pages=[2,50,3,300];
for(const mode of ['extent','bottom','mid']){
  for(const n of pages){
    const p=P[n-1];
    const f=fitFor(p,mode,3.60);
    let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${W_IMG}" height="${H_IMG}">`;
    const colors=['#e11','#06c','#0a0','#a0a','#c60'];
    p.entries.forEach((e,i)=>{
      for(const r of e.rs){
        const x0=f.tx+r[0]*f.sx, y0=f.ty+r[1]*f.sy, x1=f.tx+r[2]*f.sx, y1=f.ty+r[3]*f.sy;
        svg+=`<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}" fill="none" stroke="${colors[i%5]}" stroke-width="3"/>`;
      }
      const r=e.rs[0];
      svg+=`<text x="${f.tx+r[0]*f.sx+6}" y="${f.ty+r[1]*f.sy+34}" font-size="34" fill="${colors[i%5]}" font-family="sans-serif">${e.s}:${e.a}</text>`;
    });
    svg+='</svg>';
    const buf=await sharp(`public/quran/pages/${n}.webp`).flatten({background:'#fff'})
      .composite([{input:Buffer.from(svg)}]).png().toBuffer();
    await sharp(buf).resize(640).png().toFile(`/downloads/ovm-${mode}-${n}.png`);
  }
}
console.log('done');
