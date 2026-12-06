import {validateRelationSource} from './math.mjs';

const superDigits={'⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9','⁻':'-','⁺':'+'};

// Normalize only notation accepted by the exact checker. Letters outside
// the supported variable stay visible to the user instead of being removed.
export function transcribeDisplayedRelation(text) {
  const expression=text.trim()
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/gu,digits=>'^('+[...digits].map(char=>superDigits[char]).join('')+')')
    .replace(/[−–]/gu,'-').replace(/[×·]/gu,'*').replace(/[÷∕⁄]/gu,'/')
    .replaceAll('≤','<=').replaceAll('≥','>=').replaceAll('≠','!=')
    .replace(/\s+/gu,'')
    .replace(/(\d|\))(?=x)/gu,'$1*')
    .replace(/([\dx)])(?=\()/gu,'$1*');
  if(!/[=<>]/u.test(expression)||!/x/u.test(expression)||!/^[x\d.,()+*/=<>!^-]+$/u.test(expression)) return null;
  return validateRelationSource(expression)?expression:null;
}

function linePosition([left,top,right,bottom]) {
  return [(left+right)*.5,(top+bottom)*.5];
}

function sameLine(a,b) {
  const [x,y]=linePosition(a),[u,v]=linePosition(b);
  return Math.abs(x-u)<.07&&Math.abs(y-v)<.045;
}

// Require the same printed expression in adjacent observations from the same
// position. A lone reading might be an animation, cursor, or recognition error.
export function readRepeatedRelations(samples,step) {
  const groups=[];
  for(const frame of samples) {
    for(const line of frame.lines) {
      if(!line.box||line.confidence<.55)continue;
      const expression=transcribeDisplayedRelation(line.text);
      if(!expression)continue;
      const prior=groups.findLast(item=>item.expression===expression&&item.last<frame.time&&
        frame.time-item.last<=step*1.12&&sameLine(item.box,line.box));
      if(prior) {
        prior.last=frame.time;
        prior.count++;
        if(line.confidence>prior.confidence) {
          prior.time=frame.time;
          prior.text=line.text;
          prior.box=line.box;
          prior.confidence=line.confidence;
        }
      } else groups.push({expression,text:line.text,first:frame.time,last:frame.time,
        time:frame.time,box:line.box,confidence:line.confidence,count:1});
    }
  }
  return groups.filter(item=>item.count>=2)
    .sort((a,b)=>a.first-b.first || a.box[1]-b.box[1] || a.box[0]-b.box[0]);
}
