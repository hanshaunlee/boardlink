export function screenWords(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('−','-').replaceAll('≤','<=').replaceAll('≥','>=').match(/<=|>=|[\p{L}]+|\p{N}+(?:[.,]\p{N}+)*|[-+*=<>^]/gu) ?? [];
}

// Keep short tokens strict. A single insertion, deletion, or substitution
// in a longer token helps with OCR mistakes without making acronyms fuzzy.
function closeWord(a,b) {
  if(a===b) return true;
  if(!/^\p{L}{5,}$/u.test(a) || !/^\p{L}{5,}$/u.test(b) || Math.abs(a.length-b.length)>1) return false;
  if(a.length>b.length) return closeWord(b,a);
  let x=0,y=0,differences=0;
  while(x<a.length && y<b.length) {
    if(a[x]===b[y]) {x++;y++;continue;}
    if(++differences>1) return false;
    if(a.length===b.length) x++;
    y++;
  }
  return differences+(x<a.length || y<b.length ? 1 : 0)<=1;
}

function textMatchesInFrame(frame,wanted) {
  const matches=[];
  for(const line of frame.lines) {
    const words=line.words;
    for(let i=0;i<=words.length-wanted.length;i++) {
      let exact=0,match=true;
      for(let j=0;j<wanted.length;j++) {
        if(words[i+j]===wanted[j]) exact++;
        else if(!closeWord(words[i+j],wanted[j])) {match=false;break;}
      }
      if(!match || exact<wanted.length-1 || exact===0) continue;
      const focus=line.wordBoxes?.slice(i,i+wanted.length);
      const focusBoxes=focus?.every(Boolean) ? focus.filter((box,i)=>i===0||box!==focus[i-1]) : [];
      const box=focusBoxes.length ? focusBoxes.reduce(([l,t,r,b],[x,y,u,v])=>[Math.min(l,x),Math.min(t,y),Math.max(r,u),Math.max(b,v)],[1,1,0,0]) : line.box;
      matches.push({...line,lineBox:line.box,time:frame.time,score:exact/wanted.length+.1*line.confidence,
        box,focusBoxes,approximate:exact!==wanted.length,endWord:i+wanted.length});
    }
  }
  return matches;
}

export function findScreenText(samples,query,step,limit=80) {
  const wanted=screenWords(query).slice(0,10);
  if(!wanted.length) return [];
  const groups=[];
  for(const frame of samples) {
    const best=textMatchesInFrame(frame,wanted).reduce((previous,match)=>!previous||match.score>previous.score?match:previous,null);
    if(!best) continue;
    const last=groups.at(-1);
    if(last && frame.time-last.end<=step*1.12) {
      last.end=frame.time;
      if(best.score>last.peak.score) last.peak=best;
    } else groups.push({start:frame.time,end:frame.time,peak:best});
  }
  return groups.sort((a,b)=>b.peak.score-a.peak.score || a.start-b.start).slice(0,limit);
}

function displayedNumber(text) {
  const candidate=text.normalize('NFKC').trim();
  if(!/^[−+-]?[$€£¥]?\s*\d+(?:(?:[.,])\d+)*(?:\s?(?:%|ms|s|kg|GB|MB|Hz|kWh|mph))?$/iu.test(candidate)) return null;
  return {display:candidate,identity:candidate.replaceAll('−','-').replace(/\s/g,'').toLowerCase()};
}
function centerBox([l,t,r,b]) { return [(l+r)/2,(t+b)/2]; }

function nearbyNumber(frame,label) {
  const candidates=[];
  const box=label.box;
  const after=label.wordTexts?.slice(label.endWord)??[];
  if(after.length && after.length<=2) {
    const direct=displayedNumber([...new Set(after)].join(' '));
    const target=label.wordBoxes?.[label.endWord];
    if(direct&&target) candidates.push({number:direct,box:target,rank:0,confidence:label.confidence});
  }
  const h=box[3]-box[1];
  for(const line of frame.lines) {
    const value=displayedNumber(line.text);
    if(!value||line.confidence<.50) continue;
    const [l,t,r,b]=line.box;
    const yGap=t-box[3],xGap=l-box[2];
    const verticalOverlap=Math.min(b,box[3])-Math.max(t,box[1]);
    if(verticalOverlap>Math.min(h,b-t)*.33 && xGap>=-.005 && xGap<=.14) {
      candidates.push({number:value,box:line.box,rank:.015+Math.max(0,xGap),confidence:line.confidence});
      continue;
    }
    const xAlignment=Math.abs(l-box[0]);
    if(yGap<-.002||yGap>Math.min(.14,Math.max(.047,h*3.75))||xAlignment>.036) continue;
    const blocked=frame.lines.some(other=>other!==line&&other.box[1]>=box[3]-.003&&other.box[3]<=t+.002&&
      other.box[0]<box[2]&&other.box[2]>box[0]&&other.words.some(token=>/\p{L}/u.test(token)));
    if(!blocked) candidates.push({number:value,box:line.box,rank:.02+yGap+2*xAlignment,confidence:line.confidence});
  }
  candidates.sort((a,b)=>a.rank-b.rank);
  const [best,other]=candidates;
  if(!best||(other&&other.number.identity!==best.number.identity&&other.rank-best.rank<.015)) return null;
  return best;
}

// Track a repeating label in a fixed part of the frame. Require a recurring
// nearby value, with the same layout, before presenting a change.
export function trackNearbyNumbers(samples,query,anchor,step) {
  const wanted=screenWords(query).slice(0,10);
  if(!wanted.length||!anchor?.focusBoxes?.length) return [];
  const [anchorX,anchorY]=centerBox(anchor.box);
  const runs=[];
  for(const frame of samples) {
    const labels=textMatchesInFrame(frame,wanted).flatMap(label=>{
      if(label.approximate||!label.focusBoxes.length) return [];
      const [x,y]=centerBox(label.box);
      const distance=Math.hypot(x-anchorX,y-anchorY);
      return distance<=.065?[{label,distance}]:[];
    }).sort((a,b)=>a.distance-b.distance);
    const best=labels[0];
    if(!best||labels[1]&&labels[1].distance-best.distance<.012) continue;
    const value=nearbyNumber(frame,best.label);
    if(!value) continue;
    const {number,box:bounds,confidence}=value;
    const previous=runs.at(-1);
    const peak={time:frame.time,box:bounds,focusBoxes:[bounds],labelBox:best.label.box,text:number.display,confidence};
    if(previous?.identity===number.identity&&frame.time-previous.end<=step*1.12) {
      previous.end=frame.time;previous.last=peak;previous.count++;
      if(peak.confidence>previous.peak.confidence+.025) previous.peak=peak;
    } else runs.push({identity:number.identity,value:number.display,start:frame.time,end:frame.time,count:1,peak,first:peak,last:peak});
  }
  const stable=runs.filter(run=>run.count>=2);
  if(stable.length<2) return stable;
  // Reject switching to a neighboring column at the time of a putative change.
  const start=centerBox(stable[0].peak.box);
  return stable.filter(run=>{
    const other=centerBox(run.peak.box);
    return Math.hypot(start[0]-other[0],start[1]-other[1])<.060;
  }).slice(0,24);
}

export function screenScanPlan(duration,at=null) {
  const last=Math.max(0,duration-.05);
  if(at===null) {
    const step=Math.max(2.5,duration/120);
    return {step,times:Array.from({length:Math.floor(last/step)+1},(_,i)=>i*step)};
  }
  // The paused frame is available first. Scan nearby timestamps outwards.
  const pivot=Math.min(last,Math.max(0,at));
  const step=.5, times=[pivot];
  for(let i=1;i<=12;i++) {
    if(pivot-i*step>=0) times.push(pivot-i*step);
    if(pivot+i*step<=last) times.push(pivot+i*step);
  }
  return {step,times};
}

export function parseScreenText(data,width,height,scope=[0,0,1,1]) {
  const output=[];
  for(const block of data.blocks??[]) for(const paragraph of block.paragraphs??[]) {
    for(const line of paragraph.lines??[]) {
      const text=line.text.trim(), words=screenWords(text);
      const box=relativeTextBox(line.bbox,width,height,scope);
      if(words.length && box) {
        const entry={text,words,box,confidence:Math.max(0,Math.min(1,line.confidence/100))||0};
        const tokens=(line.words??[]).flatMap(word=>{
          const bounds=relativeTextBox(word.bbox,width,height,scope);
          return screenWords(word.text??'').map(value=>({value,bounds,raw:word.text}));
        });
        // A word may contain multiple tokens, but every target token must
        // map to its real source position before we draw pixel marks.
        if(tokens.length===words.length && tokens.every((token,i)=>token.value===words[i])) {
          entry.wordBoxes=tokens.map(token=>token.bounds);
          entry.wordTexts=tokens.map(token=>token.raw);
        }
        output.push(entry);
      }
    }
  }
  return output;
}

function relativeTextBox(box,width,height,[l,t,r,b]) {
  if(!box) return null;
  const bounds=[box.x0/width,box.y0/height,box.x1/width,box.y1/height].map(value=>Math.max(0,Math.min(1,value)));
  if(!bounds.every(Number.isFinite)||bounds[2]<=bounds[0]||bounds[3]<=bounds[1]) return null;
  return [l+bounds[0]*(r-l),t+bounds[1]*(b-t),l+bounds[2]*(r-l),t+bounds[3]*(b-t)];
}
