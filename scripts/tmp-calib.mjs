import fs from 'node:fs';
const P=JSON.parse(fs.readFileSync('/tmp/geom.json','utf8'));
const B=JSON.parse(fs.readFileSync('/tmp/bands.json','utf8'));
const byN=new Map(B.map(b=>[b.n,b]));
let ok=0, needFit=0, bad=[];
const calib={};

function polyBands(entries){
  const ys=new Set(); const rects=[];
  for(const e of entries) for(const r of e.rs){ys.add(+r[1].toFixed(2));ys.add(+r[3].toFixed(2));rects.push({e,r});}
  const yb=[...ys].sort((a,b)=>a-b);
  const bands=[];
  for(let i=0;i+1<yb.length;i++){
    const y0=yb[i],y1=yb[i+1];
    let x0=Infinity,x1=-Infinity;
    for(const {r} of rects) if(r[1]<y1-0.01 && r[3]>y0+0.01){x0=Math.min(x0,r[0]);x1=Math.max(x1,r[2]);}
    bands.push({y0,y1,x0,x1});
  }
  return {bands,rects};
}

for(const p of P){
  const b=byN.get(p.n);
  const {bands:pb}=polyBands(p.entries);
  const W=b.W;
  let ib=b.bands.filter(x=>!( (x.y1-x.y0)>125 && (x.x1-x.x0)>0.85*W ));
  const pxs=pb.map(x=>x.x0), pxe=pb.map(x=>x.x1);
  const pageW=Math.max(...pxe)-Math.min(...pxs);
  let sxArr=[];
  for(let i=0;i<Math.min(pb.length,ib.length);i++){
    const pwid=pb[i].x1-pb[i].x0, iwid=ib[i].x1-ib[i].x0;
    if(pwid>0.95*pageW && iwid>900) sxArr.push(iwid/pwid);
  }
  const sx = sxArr.length? sxArr.sort((a,c)=>a-c)[Math.floor(sxArr.length/2)] : (1094/pageW);
  const tx = (ib.length? ib[0].x0 : 100) - Math.min(...pxs)*sx;
  const match = ib.length===pb.length;
  if(match) ok++; else {needFit++; if(bad.length<12) bad.push([p.n,ib.length,pb.length]);}
  const yMap=(yp)=>{
    if(match){
      for(let k=0;k<pb.length;k++){
        const q=pb[k];
        if(yp>=q.y0-0.01 && yp<=q.y1+0.01){
          const im=ib[k];
          const pc=(q.y0+q.y1)/2, ic=(im.y0+im.y1)/2;
          const s=(im.y1-im.y0)/(q.y1-q.y0);
          return ic+(yp-pc)*s;
        }
      }
    }
    const py0=pb[0].y0, py1=pb[pb.length-1].y1;
    const iy0=ib[0].y0, iy1=ib[ib.length-1].y1;
    return iy0+(yp-py0)*(iy1-iy0)/(py1-py0);
  };
  const ayahs=p.entries.map(e=>({
    s:e.surahNumber,a:e.ayahNumber,
    rs:e.rs.map(r=>[tx+r[0]*sx, yMap(r[1]), tx+r[2]*sx, yMap(r[3])])
  }));
  calib[p.n]={sx:+sx.toFixed(4),tx:+tx.toFixed(2),match,ayahs};
}
console.log('exact band match:',ok,'fallback:',needFit,'bad:',JSON.stringify(bad));
fs.writeFileSync('/tmp/calib.json',JSON.stringify(calib));
