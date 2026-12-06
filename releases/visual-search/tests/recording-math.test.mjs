import assert from 'node:assert/strict';
import {test} from 'node:test';
import {transcribeDisplayedRelation,readRepeatedRelations} from '../src/recording-math.mjs';

test('transcribes a narrow set of displayed math faithfully',()=>{
  assert.equal(transcribeDisplayedRelation('(x² − 1)/(x − 1) = 2'),'(x^(2)-1)/(x-1)=2');
  assert.equal(transcribeDisplayedRelation('2x ≤ 3(x − 1)'),'2*x<=3*(x-1)');
  assert.equal(transcribeDisplayedRelation('x ≠ 1'),'x!=1');
  for(const uncertain of ['x₁ = 3','x2 = 3','x = y + 3','sin(x)=0','Observed total = 23','Step 1: x = 3'])
    assert.equal(transcribeDisplayedRelation(uncertain),null,uncertain);
});

test('keeps only repeating expressions tied to distinct source positions',()=>{
  const line=(text,y)=>({text,confidence:.9,box:[.15,y,.65,y+.08]});
  const samples=[
    {time:0,lines:[line('x(x-1)=0',.2),line('x=9',.7)]},
    {time:1,lines:[line('x(x-1)=0',.2),line('x(x-1)=0',.6)]},
    {time:2,lines:[line('x=1',.2),line('x(x-1)=0',.6)]},
    {time:3,lines:[line('x=1',.2)]}
  ];
  const groups=readRepeatedRelations(samples,1);
  assert.deepEqual(groups.map(item=>[item.expression,item.first,item.last]),[
    ['x*(x-1)=0',0,1],['x*(x-1)=0',1,2],['x=1',2,3]
  ]);
});
