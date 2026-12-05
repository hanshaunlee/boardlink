export function readSearchTime(text) {
  const value=text.trim();
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (!/^\d+(?::[0-5]\d){1,2}(?:\.\d+)?$/.test(value)) return NaN;
  return value.split(':').reduce((total,field)=>total*60+Number(field),0);
}

export function makeSearchGrid(duration,{start=0,end=duration,dense=false}={}) {
  const last=Math.max(0,duration-.05);
  const first=Math.min(start,last), stop=Math.min(end,last);
  const step=dense ? .125 : Math.max(.125,(stop-first)/479);
  const times=[];
  for(let tick=0; first+tick*step<stop-.001; tick++) times.push(first+tick*step);
  times.push(stop);
  return {step,times};
}
