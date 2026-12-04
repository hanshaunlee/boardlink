// Shared by training and browser inference. The region remains in reference coordinates.
export const evidenceFeatureNames = [
  'strokeSupport','directSupport','weakComponent','completeComponents','weakTile',
  'strongTile','backgroundMatch','coverage','inkExcess','shapeBalance','coverageAtStroke',
];

export function evidenceReference(frame, box) {
  const {width,height,mask} = frame;
  const x0=Math.max(2,Math.floor(box[0]*width)), y0=Math.max(2,Math.floor(box[1]*height));
  const x1=Math.min(width-2,Math.ceil(box[2]*width)), y1=Math.min(height-2,Math.ceil(box[3]*height));
  const w=x1-x0,h=y1-y0;
  if (w<5 || h<5) return null;
  const ink=[], clean=[], tiles=[...Array(12)].map(()=>[]), regions=[];
  const marked=new Uint8Array(w*h), byPixel=new Int32Array(w*h).fill(-1);
  for(let y=y0;y<y1;y++) {
    for(let x=x0;x<x1;x++) {
      const i=y*width+x, local=(y-y0)*w+x-x0;
      if(mask[i]){
        byPixel[local]=ink.length;
        ink.push([x,y,i]);
        tiles[Math.floor((y-y0)*3/h)*4+Math.floor((x-x0)*4/w)].push(ink.length-1);
      } else if ((x+2*y)%3===0 && !(mask[i-1]||mask[i+1]||mask[i-width]||mask[i+width])) clean.push([x,y,i]);
    }
  }
  if(ink.length<15 || clean.length<12) return null;
  for(let i=0;i<byPixel.length;i++){
    if (byPixel[i]<0 || marked[i]) continue;
    const pending=[i], comp=[];
    marked[i]=1;
    while(pending.length){
      const p=pending.pop();
      comp.push(byPixel[p]);
      for(let dy=-1;dy<=1;dy++) {
        for(let dx=-1;dx<=1;dx++) {
          const u=p%w+dx,v=Math.floor(p/w)+dy,n=v*w+u;
          if(u<0||u>=w||v<0||v>=h||marked[n]||byPixel[n]<0)continue;
          marked[n]=1; pending.push(n);
        }
      }
    }
    if(comp.length>=Math.max(5,ink.length*.021)) regions.push(comp);
  }
  return {frame,box,ink,clean,tiles:tiles.filter(t=>t.length>=5),regions};
}

export function evidenceFeatures(reference, frame, shift=[0,0,1]) {
  const {width,height,gray,mask}=frame, source=reference.frame.gray;
  const [dx,dy,scale]=shift, [a,b,c,d]=reference.box;
  const mx=(a+c)*width/2,my=(b+d)*height/2;
  function at([x,y]) {
    const u=Math.round(mx+(x-mx)*scale+dx),v=Math.round(my+(y-my)*scale+dy);
    return u>0&&u<width-1&&v>0&&v<height-1 ? v*width+u : -1;
  }
  const {ink,clean,regions,tiles}=reference, matches=new Float32Array(ink.length);
  let strong=0,total=0,covered=0,closeColor=0,cleanSeen=0,extra=0;
  for(const [index,pt] of ink.entries()){
    const j=at(pt);
    if(j<0)continue;
    const diff=Math.abs(source[pt[2]]-gray[j]);
    if(diff<48)closeColor++;
    if(mask[j]&&diff<48){matches[index]=1;strong++}
    else if([j-1,j+1,j-width,j+width].some(k=>mask[k]&&Math.abs(source[pt[2]]-gray[k])<42))matches[index]=.45;
    total+=matches[index];
    covered++;
  }
  for(const pt of clean){
    const j=at(pt);
    if(j<0) continue;
    if(!mask[j] && Math.abs(source[pt[2]]-gray[j])<22)cleanSeen++;
    if(mask[j])extra++;
  }
  const aggregate = groups=>groups.map(group=>group.reduce((sum,index)=>sum+matches[index],0)/group.length).sort((x,y)=>x-y);
  const all=total/ink.length, component=aggregate(regions), tile=aggregate(tiles);
  const percentile=(values,q)=>values.length?values[Math.floor((values.length-1)*q)]:all;
  const balance=tile.length?(percentile(tile,.8)-percentile(tile,.15)):0;
  return [all,strong/ink.length,percentile(component,.15),
    component.length?component.filter(score=>score>=.65).length/component.length:all,
    percentile(tile,.15),percentile(tile,.8),cleanSeen/clean.length,
    covered/ink.length,extra/clean.length,balance,closeColor/ink.length];
}
