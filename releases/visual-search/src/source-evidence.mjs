const uninformative = new Set(('a an and are at about be been by can could did do does for from had has have how ' +
  'i in is it me of on or our say said see she show so something tell that the their them then there these they this those ' +
  'to use used was we were what when where which who why will with would you your').split(' '));

const technicalAliases = [
  ['divide','division','dividing','divided'], ['multiply','multiplication','multiplying','multiplied'],
  ['cancel','cancellation','canceling','cancelling','cancelled','canceled'],
  ['nonzero','non-zero','non zero'], ['derivative','derivatives','differentiate','differentiation'],
  ['assumption','assumptions','condition','conditions','requirement','requirements'],
  ['solve','solves','solution','solutions'], ['pivot','pivots','pivoting'],
  ['minimize','minimization','minimizing','minimise','minimisation'],
  ['eigenvalue','eigenvalues'],
  ['semidefinite','semi-definite','semi definite'], ['singular','singularity','singularities'],
  ['converge','converges','converged','convergence'],
];

const aliasKey = new Map(technicalAliases.flatMap(group=>group.filter(term=>!term.includes(' ')).map(term=>[term,group[0]])));
const textSequence = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'')
  .replaceAll('−','-').replaceAll('≤','<=').replaceAll('≥','>=').replaceAll('≠','!=')
  .replace(/\bnon[- ]zero\b/g,'nonzero').replace(/\bsemi[- ]definite\b/g,'semidefinite')
  .match(/<=|>=|!=|[\p{L}]+|\p{N}+(?:[.,]\p{N}+)*|[-+*/=<>^]/gu)??[];

function keywords(text) {
  return textSequence(text).filter(term=>!uninformative.has(term)).map(term=>aliasKey.get(term)??term);
}

function contextualCaptionAt(cues,index) {
  const anchor=cues[index];
  const from=anchor.a-5,to=anchor.b+5;
  const result=[];
  for(let i=Math.max(0,index-4);i<Math.min(cues.length,index+5);i++){
    const cue=cues[i];
    if(cue.b>=from&&cue.a<=to) result.push(cue);
  }
  return result;
}

function documentFrequency(documents,terms) {
  const counts = new Map(terms.map(term=>[term,0]));
  for(const document of documents) {
    const distinct=new Set(document.tokens);
    for(const term of terms) if(distinct.has(term)) counts.set(term,counts.get(term)+1);
  }
  return counts;
}

function termWeight(term,counts,n) {
  const frequency=counts.get(term)??0;
  return Math.log(1+(n-frequency+.5)/(frequency+.5));
}

function scoreEvidence(document,terms,weights,averageLength) {
  const distinct=new Set(document.tokens);
  const direct=new Set(keywords(document.text));
  const count=terms.filter(term=>distinct.has(term)).length;
  const directlySeen=terms.filter(term=>direct.has(term)).length;
  const required=terms.length===1?1:Math.max(2,Math.ceil(terms.length*.35));
  if(count<required||!directlySeen) return 0;
  const hardTerms=terms.filter(term=>/^\d/u.test(term));
  if(hardTerms.length&&hardTerms.every(term=>!direct.has(term))) return 0;
  const lengthFactor=.8+.6*Math.min(2,document.tokens.length/Math.max(1,averageLength));
  let total=0;
  for(const term of terms) {
    if(!distinct.has(term)) continue;
    const hitCount=document.tokens.filter(word=>word===term).length;
    total+=(weights.get(term)??0)*(hitCount*2.2/(hitCount+lengthFactor))*(direct.has(term)?1.3:1);
  }
  return total*(.5+count/terms.length)+(document.kind==='screen'&&directlySeen===terms.length?.4:0);
}

function isRepeat(a,b) {
  if(a.kind!==b.kind)return false;
  if(a.kind==='caption')return Math.abs(a.start-b.start)<7;
  if(textSequence(a.text).join(' ')!==textSequence(b.text).join(' '))return false;
  const [l,t,r,bottom]=a.box,[x,y,u,v]=b.box;
  return Math.hypot((l+r-x-u)*.5,(t+bottom-y-v)*.5)<.045&&Math.abs(a.start-b.start)<10;
}

// Captions supply nearby context. Every entry still points to a single
// untouched cue or source line so a related result can be independently read.
export function findSourceEvidence({cues=[],samples=[]},query,limit=6) {
  const terms=[...new Set(keywords(query))].slice(0,20);
  if(!terms.length)return [];
  const documents = cues.map((cue,index) => ({
    kind:'caption',start:cue.a,end:cue.b,text:cue.line,box:[0,0,1,1],
    context:contextualCaptionAt(cues,index).map(row=>row.line).join(' ')
  }));
  for(const {time,lines} of samples) {
    for(const line of lines) {
      if(!line.box||line.confidence<.47)continue;
      documents.push({kind:'screen',start:time,end:time,text:line.text,box:line.box,
        context:line.text,focusBoxes:line.wordBoxes,words:line.words});
    }
  }
  for(const document of documents)document.tokens=keywords(document.context);
  if(!documents.length)return [];
  const counts=documentFrequency(documents,terms);
  const weights=new Map(terms.map(term=>[term,termWeight(term,counts,documents.length)]));
  const averageLength=documents.reduce((sum,item)=>sum+item.tokens.length,0)/documents.length;
  const matches=[];
  for(const {tokens,...document} of documents) {
    const score=scoreEvidence({...document,tokens},terms,weights,averageLength);
    if(score>0)matches.push({...document,score});
  }
  const selected=[];
  for(const entry of matches.sort((a,b)=>b.score-a.score||a.start-b.start)) {
    if(selected.some(other=>isRepeat(other,entry)))continue;
    const wordBoxes=entry.focusBoxes?.filter((box,i)=>box&&terms.includes(aliasKey.get(entry.words?.[i])??entry.words?.[i]));
    const evidence={...entry,focusBoxes:wordBoxes?[...new Set(wordBoxes)]:[]};
    selected.push(evidence);
    if(selected.length>=limit)break;
  }
  return selected;
}
