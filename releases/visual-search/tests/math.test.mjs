import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkMath,verifyRelationStep,verifySchurComplement} from '../src/math.mjs';

const cases = [
  ['relation','(x^2-1)/(x-1)=2','x+1=2',/Different.*x = 1/],
  ['relation','(x^2-1)/(x-1)=4','x+1=4',/^Equivalent/],
  ['relation','x/(x-1)>0','x*(x-1)>0',/^Equivalent/],
  ['relation','x/(x-1)<=0','x*(x-1)<=0',/Different.*x = 1/],
  ['relation','-2*x<6','x>-3',/^Equivalent/],
  ['relation','1/(1/x)=0','x=0',/Different.*x = 0/],
  ['relation','(1/x)^0=1','1=1',/Different.*x = 0/],
  ['relation','x^2=2','x^4=4',/^Equivalent/],
  ['relation','x^2<2','x^2<=2',/Different.*isolated real root/],
  ['relation','x^3-x=0','x*(x-1)*(x+1)=0',/^Equivalent/],
  ['relation','x^2+1=0','x^4+1=0',/^Equivalent/],
  ['relation','0.1*x=0.3','x=3',/^Equivalent/],
  ['derivative','1/(x-2)','-1/(x-2)^2',/^Correct/],
  ['derivative','(x^2-1)/(x-1)','1',/domains differ.*x = 1/],
  ['derivative','x^3','2*x',/^Incorrect/],
  ['derivative','x^2/x','1+(x-x)/(x+1)',/domains differ/],
  ['convex','2,1;1,2','',/^Positive definite/],
  ['convex','1/3,1/3;1/3,1/3','',/^Positive semidefinite and singular/],
  ['convex','1,2;2,1','',/minor on indices 1, 2 is -3/],
  ['convex','1,0,0;0,0,0;0,0,10','',/^Positive semidefinite/],
];
for (const [mode, a, b, expected] of cases) {
  test(mode + ' · ' + a + (b ? ' compared with ' + b : ''), () => assert.match(checkMath(mode, a, b), expected));
}
test('invalid or unsupported math abstains', () => {
  assert.throws(() => checkMath('relation', '1/(x-x)=1', 'x=1'), /always zero/);
  assert.throws(() => checkMath('derivative', 'sin(x)', 'cos(x)'), /Unsupported/);
  assert.throws(() => checkMath('convex', '1,0;1,2'), /symmetric/);
});

test('64 exact transformed inequalities preserve their solution set', () => {
  for (let a = 1; a <= 8; a++) {
    for (let b = -4; b <= 3; b++) {
      const boundary = a * b;
      assert.match(checkMath('relation', `${a}*(x-(${b}))<=0`, `${a}*x<=${boundary}`), /^Equivalent/);
    }
  }
});

test('an assumption restricts the actual real solution set', () => {
  const first=verifyRelationStep('(x^2-1)/(x-1)=2','x+1=2','x > 0 and x != 1');
  assert.equal(first.verdict,'equivalent');
  assert.deepEqual(first.witnesses,{introduced:null,lost:null});
  const second=verifyRelationStep('(x^2-1)/(x-1)=2','x+1=2','x > 0');
  assert.equal(second.verdict,'introduced');
  assert.equal(second.witnesses.introduced,'x = 1');
  const irrational=verifyRelationStep('x^2<2','x^2<=2','x > 0 ∧ x < 2');
  assert.equal(irrational.verdict,'introduced');
  assert.match(irrational.witnesses.introduced,/isolated real root/);
});

test('distinguishes losing, introducing and replacing solutions', () => {
  assert.equal(verifyRelationStep('x^2=x','x=1').verdict,'lost');
  assert.equal(verifyRelationStep('x=1','x^2=x').verdict,'introduced');
  const replacement=verifyRelationStep('x=1','x=2');
  assert.deepEqual(replacement.witnesses,{introduced:'x = 2',lost:'x = 1'});
  assert.match(replacement.summary,/adds x = 2 and removes x = 1/);
  const empty=verifyRelationStep('x=1','x=2','x < -2 && x > 1');
  assert.equal(empty.verdict,'inconsistent-assumptions');
  assert.match(empty.summary,/no common real solution/);
});

test('checks derivative domains inside the assumptions', () => {
  const left='(x^2-1)/(x-1)';
  assert.match(checkMath('derivative',left,'1','x != 1'),/^Correct derivative under/);
  assert.match(checkMath('derivative',left,'1','x=1'),/domains differ at x = 1/);
  assert.match(checkMath('derivative','1/x','-1/x^2','x=0'),/undefined throughout/);
  assert.match(checkMath('derivative','x','1','x<=0 and x>0'),/no common real solution/);
});

test('Schur complements preserve rational denominators and use the positive-definite hypothesis', () => {
  const scalar=verifySchurComplement('2,1;1,3',1,'5/2');
  assert.deepEqual(scalar.complement,[['5/2']]);
  assert.equal(scalar.agrees,true);
  assert.equal(scalar.verdict,'positive-definite');
  const singular=verifySchurComplement('4,2;2,1',1,'0');
  assert.deepEqual(singular.complement,[['0']]);
  assert.equal(singular.verdict,'psd-singular');
  const wrong=verifySchurComplement('2,1,1;1,2,0;1,0,1',2,'1/2');
  assert.deepEqual(wrong.difference,{row:1,column:1,expected:'1/3',proposed:'1/2'});
  const indefinite=verifySchurComplement('4,3;3,1',1);
  assert.equal(indefinite.verdict,'indefinite-or-negative');
  assert.equal(verifySchurComplement('0,0;0,1',1).verdict,'leading-block-condition');
  assert.equal(verifySchurComplement('-1,0;0,1',1).verdict,'leading-block-condition');
  assert.throws(()=>verifySchurComplement('2,0;1,3',1),/symmetric/);
  assert.throws(()=>verifySchurComplement('2,1;1,3',2),/smaller/);
});

test('negative integer powers preserve poles and derivative domains',()=>{
  assert.match(checkMath('relation','(x-1)^-1=1','x=2'),/^Equivalent/);
  assert.match(checkMath('relation','x^(-2)>=0','x^2>=0'),/Different.*x = 0/);
  assert.match(checkMath('derivative','(x+3)^-2','-2*(x+3)^(-3)'),/^Correct/);
  assert.match(checkMath('relation','(x/x)^(-1)=1','1=1'),/Different.*x = 0/);
  assert.throws(()=>checkMath('relation','x^(-9)=1','x=1'),/integer exponent/);
  assert.throws(()=>checkMath('relation','x^(1/2)=1','x=1'),/integer exponent/);
});
