export function movablePanel(seed,style='meter') {
  const patchWidth=48,patchHeight=30;
  function prng(key) {return ()=>{key=(Math.imul(1664525,key)+1013904223)>>>0;return key/4294967296;};}
  const random=prng(seed),marks=Array.from({length:56},()=>{
    return {x:Math.floor(random()*47),y:Math.floor(random()*28),w:1+Math.floor(random()*4),
      h:1+Math.floor(random()*3),gray:30+Math.floor(random()*177)};
  });
  const panel=(state,variant=false)=>{
    const output=new Uint8Array(patchWidth*patchHeight*4);
    for(let y=0;y<patchHeight;y++) for(let x=0;x<patchWidth;x++){
      const border=x===0||y===0||x===patchWidth-1||y===patchHeight-1;
      let intensity=border?35:style==='meter'?185:75;
      for(const mark of marks) if(x>=mark.x&&x<mark.x+mark.w&&y>=mark.y&&y<mark.y+mark.h)intensity=mark.gray;
      if(variant&&((x+y)%11<3))intensity=255-intensity;
      let color=[intensity,intensity,intensity,255];
      if(x>=19&&x<31&&y>=11&&y<20)color=state==='earlier'?[216,53,46,255]:[40,213,96,255];
      output.set(color,(y*patchWidth+x)*4);
    }
    return output;
  };
  function frame(state,{x=50,y=16,salt=3,scene=1,illumination=1,nudge=0,occluded=false,duplicate=false,foreign=false,missing=false}={}) {
    const w=158,h=94,data=new Uint8Array(w*h*4),dither=prng(salt);
    const main=panel(state,foreign);
    const white=(value)=>Math.max(0,Math.min(255,Math.round(value)));
    for(let row=0;row<h;row++) for(let col=0;col<w;col++) {
      const remapX=duplicate&&col>=4&&col<4+patchWidth&&row>=62?-4:-x;
      const remapY=duplicate&&col>=4&&col<4+patchWidth&&row>=62?-62:-y;
      const u=col+remapX,v=row+remapY,at=(row*w+col)*4;
      let value=[42+scene*18+(col*row)%65,70+scene*14+(row+col*2)%80,80+scene*11+(col*32+row)%95];
      if(!missing&&u>=0&&u<patchWidth&&v>=0&&v<patchHeight) {
        const origin=(v*patchWidth+u)*4;
        if(occluded&&u>=16&&u<36&&v>=6&&v<=23)value=[113,78,60];
        else value=[main[origin],main[origin+1],main[origin+2]];
      }
      const noise=(dither()-.5)*nudge;
      for(let c=0;c<3;c++)data[at+c]=white(value[c]*illumination+noise);
      data[at+3]=255;
    }
    return {data,w,h};
  }
  return {patchWidth,patchHeight,panel,frame};
}
