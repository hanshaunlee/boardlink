const raisedDigits={'⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9','⁻':'-','⁺':'+'};

export function screenWords(value) {
  const text=value.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/gu,run=>' ^ '+[...run].map(symbol=>raisedDigits[symbol]).join(''))
    .replaceAll('≠','!=')
    .normalize('NFKD')
    .replace(/\p{M}/gu,'')
    .toLowerCase()
    .replace(/[−–]/gu,'-')
    .replace(/[×·]/gu,'*')
    .replace(/[÷∕⁄]/gu,'/')
    .replaceAll('≤','<=')
    .replaceAll('≥','>=');
  return text.match(/<=|>=|!=|[\p{L}]+|\p{N}+(?:[.,]\p{N}+)*|[-+*/=<>^()[\]{}|√∞]/gu)??[];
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
        box,focusBoxes,approximate:exact!==wanted.length,startWord:i,endWord:i+wanted.length});
    }
  }
  return matches;
}

function textTrackDistance(earlier,later) {
  const [al,at,ar,ab]=earlier,[bl,bt,br,bb]=later;
  const width=Math.min(ar-al,br-bl),height=Math.min(ab-at,bb-bt);
  if(width<=0||height<=0) return Infinity;
  const dy=Math.abs((at+ab-bt-bb)*.5),dx=Math.abs((al+ar-bl-br)*.5);
  if(dy>Math.max(.017,height*.75)||dx>Math.max(.035,width*.55)) return Infinity;
  const intersects= Math.max(0,Math.min(ar,br)-Math.max(al,bl))*
    Math.max(0,Math.min(ab,bb)-Math.max(at,bt));
  const overlap=intersects/Math.min((ar-al)*(ab-at),(br-bl)*(bb-bt));
  return dx+dy+(1-overlap)*.02;
}

export function findScreenText(samples,query,step,limit=80) {
  const wanted=screenWords(query);
  if(!wanted.length) return [];
  const groups=[];
  let recent=[];
  for(const frame of samples) {
    recent=recent.filter(group=>frame.time-group.end<=step*1.12);
    const candidates=textMatchesInFrame(frame,wanted).sort((a,b)=>b.score-a.score);
    // Several occurrences of the same query can be visible at the same time.
    // Keep all distinct positions available as independently clickable evidence.
    const distinct=[];
    for(const match of candidates) {
      if(!distinct.some(other=>textTrackDistance(other.box,match.box)<.006)) distinct.push(match);
    }
    const proposals=[];
    for(const group of recent) for(const match of distinct) {
      const distance=textTrackDistance(group.lastBox,match.box);
      if(Number.isFinite(distance)) proposals.push({group,match,distance});
    }
    proposals.sort((a,b)=>a.distance-b.distance || b.match.score-a.match.score);
    const usedGroups=new Set(),usedMatches=new Set();
    for(const {group,match} of proposals) {
      if(usedGroups.has(group)||usedMatches.has(match)) continue;
      usedGroups.add(group);usedMatches.add(match);
      group.end=frame.time;
      group.lastBox=match.box;
      if(match.score>group.peak.score) group.peak=match;
    }
    for(const peak of distinct) {
      if(usedMatches.has(peak)) continue;
      const group={start:frame.time,end:frame.time,peak,lastBox:peak.box};
      groups.push(group);recent.push(group);
    }
  }
  return groups.sort((a,b)=>b.peak.score-a.peak.score || a.start-b.start).slice(0,limit)
    .map(({start,end,peak})=>({start,end,peak}));
}

function displayedNumber(text) {
  const candidate=text.normalize('NFKC').trim();
  if(!/^[−+-]?[$€£¥]?\s*\d+(?:(?:[.,])\d+)*(?:\s?(?:%|ms|s|kg|GB|MB|Hz|kWh|mph))?$/iu.test(candidate)) return null;
  return {display:candidate,identity:candidate.replaceAll('−','-').replace(/\s/g,'').toLowerCase()};
}
function centerBox([l,t,r,b]) { return [(l+r)/2,(t+b)/2]; }

function valueBounds(boxes) {
  const found=boxes.filter(Boolean);
  if(!found.length)return null;
  return found.reduce(([left,top,right,bottom],[l,t,r,b])=>[
    Math.min(left,l),Math.min(top,t),Math.max(right,r),Math.max(bottom,b)
  ],[1,1,0,0]);
}

function nearbyNumber(frame,label) {
  const candidates=[],box=label.box;
  function inline(start,end,separatorAtStart=false) {
    const words=label.wordTexts?.slice(start,end)??[];
    const first=separatorAtStart&&words[0]==='='?1:0;
    if(words.length-first<1||words.length-first>2)return;
    const number=displayedNumber([...new Set(words.slice(first))].join(' '));
    const bounds=valueBounds(label.wordBoxes?.slice(start+first,end)??[]);
    if(number&&bounds)candidates.push({number,box:bounds,rank:0,confidence:label.confidence});
  }
  inline(label.endWord,label.words.length,true);
  inline(0,label.startWord);
  const [left,top,right,bottom]=box;
  const rowHeight=bottom-top,center=(left+right)*.5;
  for(const line of frame.lines) {
    const value=displayedNumber(line.text);
    if(!value||line.confidence<.50)continue;
    const [l,t,r,b]=line.box;
    const rowOverlap=Math.min(b,bottom)-Math.max(t,top);
    const aboveOrBelow=Math.abs((b+t-bottom-top)*.5);
    const rightGap=l-right,leftGap=left-r;
    const horizontalGap=Math.max(rightGap,leftGap);
    if(rowOverlap>Math.min(rowHeight,b-t)*.33&&horizontalGap>=-.005&&horizontalGap<=.14) {
      const gapStart=rightGap>leftGap?right:r,gapEnd=rightGap>leftGap?l:left;
      const blocked=frame.lines.some(other=>other!==line&&other.box[0]>=gapStart-.002&&other.box[2]<=gapEnd+.002&&
        Math.abs((other.box[1]+other.box[3]-top-bottom)*.5)<Math.max(.016,aboveOrBelow+.012)&&
        other.words.some(token=>/\p{L}/u.test(token)));
      if(!blocked)candidates.push({number:value,box:line.box,rank:.015+Math.max(0,horizontalGap),confidence:line.confidence});
      continue;
    }
    const below=t-bottom;
    const alignment=Math.min(Math.abs(l-left),Math.abs((l+r)*.5-center));
    const shared=Math.min(r,right)-Math.max(l,left);
    if(below<-.002||below>Math.min(.14,Math.max(.047,rowHeight*3.75))||
      alignment>.032||shared<Math.min(r-l,right-left)*.38)continue;
    const blocked=frame.lines.some(other=>other!==line&&other.box[1]>=bottom-.003&&other.box[3]<=t+.002&&
      other.box[0]<right&&other.box[2]>left&&other.words.some(token=>/\p{L}/u.test(token)));
    if(!blocked)candidates.push({number:value,box:line.box,rank:.02+below+2*alignment,confidence:line.confidence});
  }
  candidates.sort((a,b)=>a.rank-b.rank);
  const [best,other]=candidates;
  if(!best||(other&&other.number.identity!==best.number.identity&&other.rank-best.rank<.015))return null;
  return best;
}

// Track a repeating label in a fixed part of the frame. Require a recurring
// nearby value, with the same layout, before presenting a change.
export function trackNearbyNumbers(samples,query,anchor,step) {
  const wanted=screenWords(query);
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

// Visit the timeline broadly before reading every interval. The completed
// index contains exactly the same timestamps as a chronological scan.
function prioritizeScreenSamples(times) {
  if(times.length<=24) return times;
  const planned=[times[0],times.at(-1)],pending=[[1,times.length-2]];
  for(let i=0;i<pending.length;i++) {
    const [first,last]=pending[i],center=Math.floor((first+last)/2);
    planned.push(times[center]);
    if(center>first) pending.push([first,center-1]);
    if(center<last) pending.push([center+1,last]);
  }
  return planned;
}

export function readCaptionWindowsFirst(times,windows,limit=9) {
  const preferred=[];
  for(const {start,end} of windows) {
    const midpoint=(start+end)*.5;
    const nearest=times.filter(time=>time>=start&&time<=end)
      .sort((a,b)=>Math.abs(a-midpoint)-Math.abs(b-midpoint)).slice(0,3);
    for(const time of nearest) {
      if(preferred.includes(time)) continue;
      preferred.push(time);
      if(preferred.length===limit) return [...preferred,...times.filter(value=>!preferred.includes(value))];
    }
  }
  return [...preferred,...times.filter(time=>!preferred.includes(time))];
}

export function screenScanPlan(duration,at=null) {
  const last=Math.max(0,duration-.05);
  if(at===null) {
    const step=Math.max(2.5,duration/120);
    const times=Array.from({length:Math.floor(last/step)+1},(_,i)=>i*step);
    return {step,times:prioritizeScreenSamples(times)};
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


export function readReviewIntent(input) {
  const raw=input.trim().replace(/[.?!]+$/u,'').trim();
  const command=raw.match(/^(?:when did|find when)\s+(.+?)\s+(?:change|changed|switch|switched|go|went)\s+from\s+(.+?)\s+to\s+(.+)$/iu);
  if(command) {
    const [,phrase,earlier,later]=command;
    const before=displayedNumber(earlier),after=displayedNumber(later);
    const label=phrase.replace(/^["“]|["”]$/gu,'').trim();
    if(label&&before&&after&&before.identity!==after.identity) {
      return {type:'transition',label,earlier:before.identity,later:after.identity};
    }
  }
  const open=raw.match(/^(?:when did\s+(.+?)\s+change|find when\s+(.+?)\s+(?:change|changes|changed))$/iu);
  if(open) {
    const label=(open[1]??open[2]).replace(/^["“]|["”]$/gu,'').trim();
    if(label)return {type:'transition',label};
  }
  return {type:'words',label:input.trim()};
}

export function resolveVisibleValueTransitions(samples,query,step,resolveChanges=true) {
  const request=readReviewIntent(query);
  const hits=findScreenText(samples,request.label,step);
  if(request.type==='words'||!resolveChanges)return {request,hits,choices:[]};
  const distinct=[];
  for(const hit of hits) {
    if(hit.peak.approximate||!hit.peak.focusBoxes.length)continue;
    const [x,y]=centerBox(hit.peak.box);
    const same=distinct.some(other=>textTrackDistance(other.peak.box,hit.peak.box)<.02);
    if(!same)distinct.push({x,y,peak:hit.peak});
  }
  const choices=[];
  for(const subject of distinct) {
    const states=trackNearbyNumbers(samples,request.label,subject.peak,step);
    for(let i=1;i<states.length;i++) {
      const [before,after]=states.slice(i-1,i+1);
      const gap=after.start-before.end;
      if(before.identity===after.identity||gap>step*2.12)continue;
      if(request.earlier&&(before.identity!==request.earlier||after.identity!==request.later))continue;
      choices.push({label:request.label,earlier:before.value,later:after.value,before:before.last,after:after.first,position:[subject.x,subject.y]});
    }
  }
  return {request,hits,choices:choices.sort((a,b)=>b.after.time-a.after.time)};
}
