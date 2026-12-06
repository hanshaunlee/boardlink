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

export function findScreenText(samples,query,step,limit=80) {
  const wanted=screenWords(query).slice(0,10);
  if(!wanted.length) return [];
  const groups=[];
  for(const frame of samples) {
    let best=null;
    for(const line of frame.lines) {
      const words=line.words;
      for(let i=0;i<=words.length-wanted.length;i++) {
        let exact=0,matches=true;
        for(let j=0;j<wanted.length;j++) {
          if(words[i+j]===wanted[j]) exact++;
          else if(!closeWord(words[i+j],wanted[j])) {matches=false;break;}
        }
        if(!matches || exact<wanted.length-1 || exact===0) continue;
        const focus=line.wordBoxes?.slice(i,i+wanted.length);
        const focusBoxes=focus?.every(Boolean) ? focus.filter((box,i)=>i===0||box!==focus[i-1]) : [];
        const box=focusBoxes.length ? focusBoxes.reduce(([l,t,r,b],[x,y,u,v])=>[Math.min(l,x),Math.min(t,y),Math.max(r,u),Math.max(b,v)],[1,1,0,0]) : line.box;
        const score=exact/wanted.length+.1*line.confidence;
        if(!best || score>best.score) best={...line,time:frame.time,score,box,focusBoxes,approximate:exact!==wanted.length};
      }
    }
    if(!best) continue;
    const last=groups.at(-1);
    if(last && frame.time-last.end<=step*1.12) {
      last.end=frame.time;
      if(best.score>last.peak.score) last.peak=best;
    } else groups.push({start:frame.time,end:frame.time,peak:best});
  }
  return groups.sort((a,b)=>b.peak.score-a.peak.score || a.start-b.start).slice(0,limit);
}

export function parseScreenText(data,width,height) {
  const output=[];
  for(const block of data.blocks??[]) for(const paragraph of block.paragraphs??[]) {
    for(const line of paragraph.lines??[]) {
      const text=line.text.trim(), words=screenWords(text);
      const box=relativeTextBox(line.bbox,width,height);
      if(words.length && box) {
        const entry={text,words,box,confidence:Math.max(0,Math.min(1,line.confidence/100))||0};
        const tokens=(line.words??[]).flatMap(word=>{
          const bounds=relativeTextBox(word.bbox,width,height);
          return screenWords(word.text??'').map(value=>({value,bounds}));
        });
        // A word may contain multiple tokens, but every target token must
        // map to its real source position before we draw pixel marks.
        if(tokens.length===words.length && tokens.every((token,i)=>token.value===words[i])) {
          entry.wordBoxes=tokens.map(token=>token.bounds);
        }
        output.push(entry);
      }
    }
  }
  return output;
}

function relativeTextBox(box,width,height) {
  if(!box) return null;
  const bounds=[box.x0/width,box.y0/height,box.x1/width,box.y1/height].map(value=>Math.max(0,Math.min(1,value)));
  return bounds.every(Number.isFinite) && bounds[2]>bounds[0] && bounds[3]>bounds[1] ? bounds : null;
}
