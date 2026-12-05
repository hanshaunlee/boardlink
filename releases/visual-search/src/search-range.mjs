export function readSearchTime(text) {
  const value=text.trim();
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (!/^\d+(?::[0-5]\d){1,2}(?:\.\d+)?$/.test(value)) return NaN;
  return value.split(':').reduce((total,field)=>total*60+Number(field),0);
}

export function makeSearchGrid(duration,{start=0,end=duration,dense=false,budget=480}={}) {
  const last=Math.max(0,duration-.05);
  const first=Math.min(start,last), stop=Math.min(end,last);
  const step=dense ? .125 : Math.max(.125,(end-start)/budget);
  const times=[];
  for(let tick=0; first+tick*step<stop-.001; tick++) times.push(first+tick*step);
  times.push(stop);
  return {step,times};
}

export function captionSearchWindows(cues,phrase,start,end) {
  const normalized=value=>value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const needle=normalized(phrase);
  const windows=[];
  if(!needle) return windows;
  for(const cue of cues) {
    if(!(' '+normalized(cue.line)+' ').includes(' '+needle+' ')) continue;
    const a=Math.max(start,cue.a-4), b=Math.min(end,cue.b+4);
    if(b<=a) continue;
    const last=windows.at(-1);
    if(last && a<=last.end) last.end=Math.max(last.end,b);
    else windows.push({start:a,end:b});
  }
  return windows;
}

export function captionSearchGrid(duration,windows,dense) {
  const seconds=windows.reduce((sum,window)=>sum+window.end-window.start,0);
  const step=dense ? .125 : Math.max(.125,seconds/480);
  const times=[];
  for(const {start,end} of windows) {
    const stop=Math.min(end,Math.max(0,duration-.05));
    for(let i=0;start+i*step<stop-.001;i++) times.push(start+i*step);
    if(stop>=start) times.push(stop);
  }
  return {step,times};
}
