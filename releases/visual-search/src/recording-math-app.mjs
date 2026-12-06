let recordingMathOriginal;
const mathSourceButtons=['mathOriginalSource','mathProposedSource'];

function clearRecordingMath() {
  recordingMathOriginal=null;
  el('recordingMathRows').replaceChildren();
  el('resetRecordingMath').hidden=true;
  message('recordingMathStatus','');
}

function openSourceRelation(source,observation) {
  if(source!==active)return;
  mathView(false);
  const {time,text,box}=observation;
  return activateResult(source,{start:time,end:time,peak:{
    time,text,box,kind:'screen',focusBoxes:[box]
  }},null,true);
}

function openRecordingMathCheck(source,original,proposed) {
  const mode=el('mathMode');
  mode.value='relation';
  mode.onchange();
  el('mathA').value=original.expression;
  el('mathB').value=proposed.expression;
  el('mathAssumptions').value='';
  el('mathSourceReferences').hidden=false;
  for(const [index,observation] of [original,proposed].entries()) {
    const control=el(mathSourceButtons[index]);
    control.textContent=(index===0?'Original at ':'Proposed at ')+clock(observation.time);
    control.onclick=()=>openSourceRelation(source,observation);
  }
  mathView(true);
  el('mathA').focus();
}

function renderRecordingMath() {
  const source=active,holder=el('recordingMathRows');
  holder.replaceChildren();
  const scope=source?.screenView;
  const item=recordingMathOriginal?.source===source?recordingMathOriginal.observation:null;
  el('resetRecordingMath').hidden=!item;
  if(!scope?.samples.length) {
    message('recordingMathStatus','Read the on-screen text first, ideally near the derivation.');
    return;
  }
  const equations=readRepeatedRelations(screenSamples(scope),scope.step);
  if(!equations.length) {
    message('recordingMathStatus','No supported equation appeared in consecutive samples. Try marking the equation and searching nearby.');
    return;
  }
  message('recordingMathStatus',item?
    'Original captured at '+clock(item.time)+'. Choose the proposed equation.':
    'Choose the original equation, then the proposed one.');
  for(const observation of equations.slice(0,20)) {
    const selected=item&&observation.expression===item.expression&&observation.time===item.time;
    const row=button('',()=>{
      if(source!==active||selected)return;
      if(item) openRecordingMathCheck(source,item,observation);
      else {
        recordingMathOriginal={source,observation};
        renderRecordingMath();
      }
    });
    row.className='screen-hit';
    row.setAttribute('aria-pressed',String(Boolean(selected)));
    const time=document.createElement('time');
    time.textContent=clock(observation.time);
    const text=document.createElement('span');
    text.textContent=observation.text;
    row.append(time,text);
    holder.append(row);
  }
}

el('findRecordingMath').onclick=renderRecordingMath;
el('resetRecordingMath').onclick=()=>{
  recordingMathOriginal=null;
  renderRecordingMath();
};
