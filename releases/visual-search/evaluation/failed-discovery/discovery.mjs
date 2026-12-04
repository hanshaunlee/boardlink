// Discover local changes without a supplied crop or reference timestamp.
// Two earlier and three later observations must support the same changed pixels.
function channelDistance(a, b, p) {
  return Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p+1] - b[p+1]), Math.abs(a[p+2] - b[p+2]));
}

function overlapFraction(a, b) {
  const area = r => (r[2]-r[0]) * (r[3]-r[1]);
  const intersection = Math.max(0, Math.min(a[2],b[2])-Math.max(a[0],b[0]))
    * Math.max(0, Math.min(a[3],b[3])-Math.max(a[1],b[1]));
  return intersection / Math.min(area(a), area(b));
}

export function sameDiscovery(a, b) {
  return Math.abs(a.after-b.after) <= 1.5 && overlapFraction(a.box,b.box) > .45;
}

export function discoverWindow(frames, width, height) {
  if (frames.length !== 6) return [];
  const [anchor, before, bridge, after, verify, hold] = frames;
  const cell = 5, cols = Math.ceil(width/cell), rows = Math.ceil(height/cell);
  const support = new Uint16Array(cols*rows), unstable = new Uint16Array(cols*rows);
  const left = new Uint16Array(cols*rows).fill(width), top = new Uint16Array(cols*rows).fill(height);
  const right = new Uint16Array(cols*rows), bottom = new Uint16Array(cols*rows);
  const transitioned = new Uint16Array(cols*rows);
  let changed = 0;
  for (let y=0; y<height; y++) {
    const band = Math.floor(y/cell)*cols;
    for (let x=0; x<width; x++) {
      const p = 4*(y*width+x);
      if (channelDistance(before.data,after.data,p) < 30) continue;
      changed++;
      const i = band+Math.floor(x/cell);
      const drift = Math.max(channelDistance(anchor.data,before.data,p),
        channelDistance(verify.data,after.data,p), channelDistance(hold.data,after.data,p));
      if (drift > 20) { unstable[i]++; continue; }
      support[i]++;
      if (channelDistance(bridge.data,after.data,p) < 20) transitioned[i]++;
      left[i] = Math.min(left[i],x); top[i] = Math.min(top[i],y);
      right[i] = Math.max(right[i],x+1); bottom[i] = Math.max(bottom[i],y+1);
    }
  }
  if (changed > width*height*.17) return [];
  const used = new Uint8Array(cols*rows), hits=[];
  for (let i=0; i<support.length; i++) {
    if (used[i] || support[i]<2) continue;
    let n=0, noise=0, early=0, x0=width,y0=height,x1=0,y1=0;
    const queue=[i]; used[i]=1;
    for (let j=0; j<queue.length; j++) {
      const k=queue[j], cx=k%cols, cy=Math.floor(k/cols);
      n+=support[k]; noise+=unstable[k]; early+=transitioned[k];
      x0=Math.min(x0,left[k]); y0=Math.min(y0,top[k]); x1=Math.max(x1,right[k]); y1=Math.max(y1,bottom[k]);
      for (let yy=Math.max(0,cy-1); yy<=Math.min(rows-1,cy+1); yy++) {
        for (let xx=Math.max(0,cx-1); xx<=Math.min(cols-1,cx+1); xx++) {
          const neighbor=yy*cols+xx;
          if (!used[neighbor] && support[neighbor]>=2) { used[neighbor]=1; queue.push(neighbor); }
        }
      }
    }
    const area=(x1-x0)*(y1-y0);
    if (n<8 || n/(n+noise)<.72 || area>width*height*.13 || n>width*height*.035 || Math.min(x1-x0,y1-y0)<2) continue;
    // A single moving edge crossing the frame rarely leaves a stable local neighborhood.
    let nearbyMotion=0;
    for (let y=Math.max(0,Math.floor(y0/cell)-1); y<=Math.min(rows-1,Math.floor(y1/cell)+1); y++) {
      for (let x=Math.max(0,Math.floor(x0/cell)-1); x<=Math.min(cols-1,Math.floor(x1/cell)+1); x++) nearbyMotion+=unstable[y*cols+x];
    }
    if (nearbyMotion>Math.max(14,n*.7)) continue;
    const padX=Math.max(4,(x1-x0)*.12), padY=Math.max(4,(y1-y0)*.25);
    hits.push({before: early/n<.1 ? bridge.time : before.time,
      after:early/n>.9 ? bridge.time : after.time,
      box:[Math.max(0,(x0-padX)/width),Math.max(0,(y0-padY)/height),
        Math.min(1,(x1+padX)/width),Math.min(1,(y1+padY)/height)],
      score:n/(1+nearbyMotion/Math.max(n,1))});
  }
  return hits.sort((a,b)=>b.score-a.score).slice(0,4);
}

export function discoverEdits(frames, width, height) {
  const hits=[];
  for (let i=5;i<frames.length;i++) {
    for (const candidate of discoverWindow(frames.slice(i-5,i+1),width,height)) {
      if (!hits.some(item=>sameDiscovery(item,candidate))) hits.push(candidate);
    }
  }
  return hits;
}
