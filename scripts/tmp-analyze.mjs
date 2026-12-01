import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const HOME = process.env.HOME;
const dir = path.join(HOME,'ayah-rects');

function parseRects(poly){
  const out=[];
  const s=poly.trim();
  if(s.startsWith('M')){
    // split subpaths on 'Z'
    for(const sub of s.split('Z')){
      const nums=(sub.match(/-?\d+(\.\d+)?/g)||[]).map(Number);
      if(nums.length<4) continue;
      let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
      for(let i=0;i+1<nums.length;i+=2){
        x0=Math.min(x0,nums[i]);x1=Math.max(x1,nums[i]);
        y0=Math.min(y0,nums[i+1]);y1=Math.max(y1,nums[i+1]);
      }
      out.push([x0,y0,x1,y1]);
    }
  } else {
    // orthogonal polygon given as "x,y x,y ..." point list (may be L-shaped)
    const nums=s.split(/[\s,]+/).filter(Boolean).map(Number);
    const pts=[];
    for(let i=0;i+1<nums.length;i+=2) pts.push([nums[i],nums[i+1]]);
    const ylev=[...new Set(pts.map(p=>p[1]))].sort((a,b)=>a-b);
    for(let i=0;i+1<ylev.length;i++){
      const y0=ylev[i], y1=ylev[i+1];
      const xs=pts.filter(p=>Math.abs(p[1]-y0)<1e-6||Math.abs(p[1]-y1)<1e-6).map(p=>p[0]);
      if(xs.length>=2) out.push([Math.min(...xs),y0,Math.max(...xs),y1]);
    }
  }
  return out;
}

async function inkBox(file){
  const img=sharp(file);
  const meta=await img.metadata();
  const {data,info}=await img.ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const ch=info.channels;
  let x0=info.width,y0=info.height,x1=-1,y1=-1;
  for(let y=0;y<info.height;y++){
    for(let x=0;x<info.width;x++){
      const a=data[(y*info.width+x)*ch+3];
      if(a>12){
        if(x<x0)x0=x; if(x>x1)x1=x;
        if(y<y0)y0=y; if(y>y1)y1=y;
      }
    }
  }
  return {w:info.width,h:info.height,box:[x0,y0,x1+1,y1+1]};
}

const pages=[];
for(let n=1;n<=604;n++){
  const id=String(n).padStart(3,'0');
  const d=JSON.parse(fs.readFileSync(path.join(dir,id+'.json'),'utf8'));
  let px0=Infinity,py0=Infinity,px1=-Infinity,py1=-Infinity;
  let rects=0;
  const entries=d.map(e=>{
    const rs=parseRects(e.polygon);
    rects+=rs.length;
    for(const r of rs){px0=Math.min(px0,r[0]);py0=Math.min(py0,r[1]);px1=Math.max(px1,r[2]);py1=Math.max(py1,r[3]);}
    return {s:e.surahNumber,a:e.ayahNumber,rs};
  });
  const ink=await inkBox(path.join('public/quran/pages',n+'.webp'));
  pages.push({n,id,count:entries.length,rects,polyBox:[px0,py0,px1,py1],ink,entries});
  if(n%50===0) process.stderr.write('.');
}
fs.writeFileSync('/tmp/geom.json',JSON.stringify(pages));
process.stderr.write('\ndone\n');
