import fs from 'node:fs';
import sharp from 'sharp';

const HOME=process.env.HOME;
const P=JSON.parse(fs.readFileSync('/tmp/geom.json','utf8'));

async function bands(n){
  const {data,info}=await sharp(`public/quran/pages/${n}.webp`).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const W=info.width,H=info.height,ch=info.channels;
  const cnt=new Int32Array(H), mn=new Int32Array(H).fill(W), mx=new Int32Array(H).fill(-1);
  for(let y=0;y<H;y++){
    let c=0,a=W,b=-1;
    const off=y*W*ch;
    for(let x=0;x<W;x++){
      if(data[off+x*ch+3]>12){c++;if(x<a)a=x;if(x>b)b=x;}
    }
    cnt[y]=c;mn[y]=a;mx[y]=b;
  }
  const raw=[];let cur=null;
  for(let y=0;y<H;y++){
    if(cnt[y]>3){ if(!cur)cur={y0:y,y1:y}; else cur.y1=y; }
    else { if(cur){raw.push(cur);cur=null;} }
  }
  if(cur)raw.push(cur);
  const merged=[];
  for(const b of raw){
    const last=merged[merged.length-1];
    if(last && b.y0-last.y1<6) last.y1=b.y1; else merged.push({...b});
  }
  for(const b of merged){
    let a=W,z=-1;
    for(let y=b.y0;y<=b.y1;y++){ if(mn[y]<a)a=mn[y]; if(mx[y]>z)z=mx[y]; }
    b.x0=a;b.x1=z+1;
  }
  return {W,H,bands:merged};
}

const out=[];
for(const p of P){
  const img=await bands(p.n);
  const ys=new Set();
  for(const e of p.entries) for(const r of e.rs){ys.add(+r[1].toFixed(2));ys.add(+r[3].toFixed(2));}
  const yb=[...ys].sort((a,b)=>a-b);
  const pb=[];for(let i=0;i+1<yb.length;i++)pb.push({y0:yb[i],y1:yb[i+1]});
  out.push({n:p.n,imgBands:img.bands.length,polyBands:pb.length,bands:img.bands,pbands:pb,W:img.W,H:img.H});
}
fs.writeFileSync('/tmp/bands.json',JSON.stringify(out));
const d={};for(const r of out){const k=r.imgBands+'/'+r.polyBands;d[k]=(d[k]||0)+1;}
console.log('img/poly band counts:',JSON.stringify(d));
console.log('p3 img',JSON.stringify(out[2].bands));
console.log('p3 poly',JSON.stringify(out[2].pbands));
console.log('p1',out[0].imgBands,out[0].polyBands,JSON.stringify(out[0].bands));
console.log('p604',out[603].imgBands,out[603].polyBands,JSON.stringify(out[603].bands.slice(0,5)));
console.log('p50',out[49].imgBands,out[49].polyBands,JSON.stringify(out[49].bands.slice(0,4)));
