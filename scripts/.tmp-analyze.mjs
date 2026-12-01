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
    const nums=s.split(/[\s,]+/).filter(Boolean).map(Number);
    for(let i=0;i+7<nums.length;i+=8){
      const xs=[nums[i],nums[i+2],nums[i+4],nums[i+6]];
      const ys=[nums[i+1],nums[i+3],nums[i+5],nums[i+7]];
      out.push([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]);
    }
    if(out.length===0 && nums.length>=8){
      const xs=nums.filter((_,i)=>i%2===0), ys=nums.filter((_,i)=>i%2===1);
      out.push([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]);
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
