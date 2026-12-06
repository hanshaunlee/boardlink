// Exact univariate real rational arithmetic. Coefficients are normalized BigInt fractions.
function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
}
function fraction(n, d = 1n) {
  if (!d) throw new Error('Division by zero.');
  const g = gcd(n, d) * (d < 0n ? -1n : 1n);
  const result = [n / g, d / g];
  if (result.some(x => x.toString().length > 1000)) throw new Error('These exact coefficients exceed the checker’s budget.');
  return result;
}
const zero = [0n, 1n], one = [1n, 1n], two = [2n, 1n];
const sign = a => a[0] < 0n ? -1 : a[0] > 0n ? 1 : 0;
const add = (a, b) => fraction(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const neg = a => [-a[0], a[1]];
const sub = (a, b) => add(a, neg(b));
const mul = (a, b) => fraction(a[0] * b[0], a[1] * b[1]);
const div = (a, b) => fraction(a[0] * b[1], a[1] * b[0]);
const decimal = token => {
  const [whole, digits = ''] = token.split('.');
  if (token.replace('.', '').length > 14) throw new Error('Use numbers with up to 14 digits.');
  return fraction(BigInt((whole || '0') + digits), 10n ** BigInt(digits.length));
};
const trim = p => {
  while (p.length > 1 && !sign(p.at(-1))) p.pop();
  return p;
};
const isZero = p => p.length === 1 && !sign(p[0]);
const constant = p => p.length === 1;
const polyAdd = (a, b) => trim(Array.from({length: Math.max(a.length, b.length)}, (_, i) => add(a[i] ?? zero, b[i] ?? zero)));
const polySub = (a, b) => polyAdd(a, b.map(neg));
function polyMul(a, b) {
  if (isZero(a) || isZero(b)) return [zero];
  if (a.length + b.length - 2 > 48) throw new Error('This polynomial exceeds the checker’s degree budget.');
  const out = Array(a.length + b.length - 1).fill(zero);
  for (const [i, x] of a.entries()) {
    for (const [j, y] of b.entries()) {
      if (sign(x) && sign(y)) out[i + j] = add(out[i + j], mul(x, y));
    }
  }
  return trim(out);
}
function polyDiv(a, b) {
  if (isZero(b)) throw new Error('Division by a zero polynomial.');
  const out = Array(Math.max(1, a.length - b.length + 1)).fill(zero), remainder = [...a];
  while (remainder.length >= b.length && !isZero(remainder)) {
    const degree = remainder.length - b.length;
    const lead = div(remainder.at(-1), b.at(-1));
    out[degree] = lead;
    for (let i = 0; i < b.length; i++) remainder[degree + i] = sub(remainder[degree + i], mul(b[i], lead));
    trim(remainder);
  }
  return [trim(out), remainder];
}
const derivative = p => p.length < 2 ? [zero] : p.slice(1).map((v, i) => mul(v, fraction(BigInt(i + 1))));
const evalAt = (p, x) => p.reduceRight((acc, c) => add(mul(acc, x), c), zero);
function monic(p) {
  return isZero(p) ? p : p.map(x => div(x, p.at(-1)));
}
function polyGcd(a, b) {
  while (!isZero(b)) [a, b] = [b, monic(polyDiv(a, b)[1])];
  return monic(a);
}
function squareFree(p) {
  return constant(p) ? [one] : monic(polyDiv(p, polyGcd(p, derivative(p)))[0]);
}

function rational(num, den = [one], holes = []) {
  if (isZero(den)) throw new Error('Division by an expression that is always zero.');
  if (num.length > 17 || den.length > 17) throw new Error('Expressions support polynomial degree up to 16.');
  // Preserve restrictions even where reducing the numerator and denominator cancels a factor.
  if (!constant(den)) holes.push(den);
  if (constant(den)) return {num: num.map(n => div(n, den[0])), den: [one], holes};
  const common = polyGcd(num, den);
  return {num: polyDiv(num, common)[0], den: polyDiv(den, common)[0], holes};
}
function combine(a, b, op) {
  const holes = [...new Set([...a.holes, ...b.holes])];
  if (op === '*') return rational(polyMul(a.num, b.num), polyMul(a.den, b.den), holes);
  if (op === '/') return rational(polyMul(a.num, b.den), polyMul(a.den, b.num), holes);
  const left = polyMul(a.num, b.den), right = polyMul(b.num, a.den);
  return rational(op === '+' ? polyAdd(left, right) : polySub(left, right), polyMul(a.den, b.den), holes);
}

function parse(text, variables = true) {
  if (text.length > 200) throw new Error('Use at most 200 characters per expression.');
  const source = text.replaceAll('−', '-').replaceAll('×', '*').trim();
  const lexer = /\s*(\d+(?:\.\d*)?|\.\d+|[x()+\-*/^])/gy;
  const tokens = [];
  let offset = 0;
  while (offset < source.length) {
    const match = lexer.exec(source);
    if (!match) throw new Error('Unsupported notation near ' + source.slice(offset, offset + 10) + '.');
    tokens.push(match[1]); offset = lexer.lastIndex;
  }
  let position = 0;
  function group() {
    const token = tokens[position++];
    if (token === '(') {
      const value = sum();
      if (tokens[position++] !== ')') throw new Error('Missing closing parenthesis.');
      return value;
    }
    if (token === 'x' && variables) return rational([zero, one]);
    if (token && /^[\d.]/.test(token)) return rational([decimal(token)]);
    throw new Error(variables ? 'Expected a number, x, or parentheses.' : 'Matrix entries must be exact numbers.');
  }
  function power() {
    const base = group();
    if (tokens[position] !== '^') return base;
    position++;
    const enclosed = tokens[position] === '(';
    if (enclosed) position++;
    const signToken = tokens[position];
    if (signToken === '+' || signToken === '-') position++;
    const token = tokens[position++];
    if (!token || !/^\d+$/.test(token) || Number(token)>8 || (enclosed&&tokens[position++]!==')')) {
      throw new Error('Use an integer exponent from -8 to 8.');
    }
    const magnitude = Number(token);
    let num = [one], den = [one];
    for (let i = 0; i < magnitude; i++) {
      num = polyMul(num,base.num);
      den = polyMul(den,base.den);
    }
    return signToken==='-'&&magnitude>0 ? rational(den,num,[...base.holes]) : rational(num,den,[...base.holes]);
  }
  function signed() {
    const token = tokens[position];
    if (token !== '+' && token !== '-') return power();
    position++;
    const value = signed();
    return token === '+' ? value : {...value, num: value.num.map(neg)};
  }
  function product() {
    let value = signed();
    while (tokens[position] === '*' || tokens[position] === '/') {
      const op = tokens[position++];
      value = combine(value, signed(), op);
    }
    return value;
  }
  function sum() {
    let value = product();
    while (tokens[position] === '+' || tokens[position] === '-') {
      const op = tokens[position++];
      value = combine(value, product(), op);
    }
    return value;
  }
  const result = sum();
  if (position !== tokens.length) throw new Error('Check parentheses and write multiplication explicitly, such as 2*x.');
  return result;
}

function sturm(p) {
  if (constant(p)) return [p];
  const chain = [p, derivative(p)];
  while (true) {
    const next = polyDiv(chain.at(-2), chain.at(-1))[1].map(neg);
    if (isZero(next)) return chain;
    const lead = next.at(-1);
    const magnitude = sign(lead) < 0 ? neg(lead) : lead;
    chain.push(next.map(value => div(value, magnitude)));
  }
}
function variations(chain, at) {
  let previous = 0, flips = 0;
  for (const p of chain) {
    const next = sign(evalAt(p, at));
    if (!next) continue;
    if (previous && previous !== next) flips++;
    previous = next;
  }
  return flips;
}
const rootsBetween = (chain, lo, hi) => variations(chain, lo) - variations(chain, hi);
const midpoint = (lo, hi) => div(add(lo, hi), two);

function isolate(p) {
  if (constant(p)) return {lo: [-1n, 1n], hi: one, roots: []};
  let bound = 2n;
  for (const c of p.slice(0, -1)) {
    const a = div(c, p.at(-1));
    const upper = (a[0] < 0n ? -a[0] : a[0]) / a[1] + 2n;
    if (upper > bound) bound = upper;
  }
  const lo = [-bound, 1n], hi = [bound, 1n], chain = sturm(p), roots = [];
  const work = [[lo, hi, rootsBetween(chain, lo, hi)]];
  let iterations = 0;
  while (work.length) {
    if (++iterations > 1500) throw new Error('The roots are too close for the checker’s exact isolation budget.');
    const [a, b, count] = work.pop();
    if (!count) continue;
    if (count === 1) { roots.push([a, b]); continue; }
    let mid = midpoint(a, b);
    while (!sign(evalAt(p, mid))) mid = midpoint(a, mid);
    const lower = rootsBetween(chain, a, mid);
    work.push([mid, b, count - lower], [a, mid, lower]);
  }
  return {lo, hi, roots};
}

function cells(polynomials) {
  const nonconstant = [...new Set(polynomials.filter(p => !constant(p)))];
  const square = new Map(nonconstant.map(p => [p, squareFree(p)]));
  let union = [one];
  for (const q of square.values()) {
    union = polyMul(union, polyDiv(q, polyGcd(union, q))[0]);
    if (union.length > 27) throw new Error('At most 26 combined roots can be checked at once.');
  }
  const chains = new Map([...square.entries()].map(([p, q]) => [p, sturm(q)]));
  const {lo, roots} = isolate(union);
  const cellAt = at => ({at, signOf: p => sign(evalAt(p, at))});
  const output = [cellAt(lo)];
  for (const [a, b] of roots) {
    let at;
    // Name simple exact counterexamples when they occur in the isolating interval.
    for (let i = 0; i <= 16 && !at; i++) {
      for (const n of new Set([i, -i])) {
        const q = [BigInt(n), 1n];
        if (sign(sub(q, a)) > 0 && sign(sub(q, b)) < 0 && !sign(evalAt(union, q))) { at = q; break; }
      }
    }
    output.push({at, bounds: [a, b], signOf: p => constant(p) ? sign(p[0]) :
      rootsBetween(chains.get(p), a, b) ? 0 : sign(evalAt(p, a))});
    output.push(cellAt(b));
  }
  return output;
}
const valueLabel = q => q[1] === 1n ? String(q[0]) : q[0] + '/' + q[1];
function witness(cell) {
  if (cell.at) return 'x = ' + valueLabel(cell.at);
  return 'an isolated real root in (' + cell.bounds.map(valueLabel).join(', ') + ')';
}
const defined = (expression, cell) => expression.holes.every(p => cell.signOf(p));

function relation(text) {
  const match = text.replaceAll('≤', '<=').replaceAll('≥', '>=').replaceAll('≠', '!=')
    .match(/^([^<>=!]+)(<=|>=|!=|=|<|>)([^<>=!]+)$/);
  if (!match) throw new Error('Each relation needs two expressions and one comparison sign.');
  return {...combine(parse(match[1]), parse(match[3]), '-'), op: match[2]};
}
export function validateRelationSource(text) {
  try {
    relation(text);
    return true;
  } catch {
    return false;
  }
}
const predicates = {'=': s => s === 0, '!=': s => s !== 0, '<': s => s < 0,
  '<=': s => s <= 0, '>': s => s > 0, '>=': s => s >= 0};
function satisfies(r, cell) {
  return Boolean(defined(r, cell) && predicates[r.op](cell.signOf(r.num) * cell.signOf(r.den)));
}
function statedConditions(text) {
  if (!text.trim()) return [];
  const conditions = text.trim().split(/\s*(?:&&|∧|\band\b|;|\n)\s*/iu);
  if (conditions.length > 6) throw new Error('Enter up to six real-variable assumptions.');
  return conditions.map(relation);
}

function permittedCells(polynomials, conditions) {
  const boundaries = conditions.flatMap(r => [r.num, r.den, ...r.holes]);
  return cells([...polynomials, ...boundaries]).filter(cell =>
    conditions.every(condition => satisfies(condition, cell)));
}

function relationComparison(left, right, assumptions) {
  const original = relation(left), proposed = relation(right);
  const scope = statedConditions(assumptions);
  const tests = permittedCells([
    original.num, original.den, proposed.num, proposed.den, ...original.holes, ...proposed.holes
  ], scope);
  let introduced, lost, firstDifference;
  for (const cell of tests) {
    const earlier = satisfies(original, cell), later = satisfies(proposed, cell);
    if (earlier === later) continue;
    firstDifference ??= {cell, earlier};
    if (earlier) lost ??= cell;
    else introduced ??= cell;
  }
  return {tests, introduced, lost, firstDifference};
}

// Each witness lies within the stated assumptions. A satisfied relation
// must be defined there, including domain holes created by cancellation.
export function verifyRelationStep(left, right, assumptions = '') {
  const result = relationComparison(left, right, assumptions);
  const scope = assumptions.trim();
  const consequence = result.lost ? (result.introduced ? 'both' : 'lost') :
    result.introduced ? 'introduced' : 'equivalent';
  const verdict = result.tests.length ? consequence : 'inconsistent-assumptions';
  const witnesses = {
    introduced: result.introduced ? witness(result.introduced) : null,
    lost: result.lost ? witness(result.lost) : null
  };
  const summary = {
    equivalent: scope ? 'Equivalent under the stated assumptions.' : 'Equivalent. Both relations have the same real solution set.',
    introduced: 'The proposed step adds solutions. At ' + witnesses.introduced + ', only the proposed relation is satisfied.',
    lost: 'The proposed step removes solutions. At ' + witnesses.lost + ', only the original relation is satisfied.',
    both: 'The proposed step adds ' + witnesses.introduced + ' and removes ' + witnesses.lost + '.',
    'inconsistent-assumptions': 'The stated assumptions have no common real solution.'
  };
  return {verdict, assumptions: scope, witnesses, summary: summary[verdict]};
}

function relationCheck(left, right, assumptions = '') {
  if (assumptions.trim()) return verifyRelationStep(left, right, assumptions).summary;
  const {firstDifference} = relationComparison(left, right, '');
  if (!firstDifference) return 'Equivalent. Both relations have the same real solution set.';
  return 'Different solution sets. At ' + witness(firstDifference.cell) +
    (firstDifference.earlier ? ', only the original relation is satisfied.' : ', only the proposed relation is satisfied.');
}

function derivativeCheck(left, right, assumptions = '') {
  const original = parse(left), proposed = parse(right);
  const conditions = statedConditions(assumptions);
  const {num, den} = original;
  const numerator = polySub(polyMul(derivative(num), den), polyMul(num, derivative(den)));
  const denominator = polyMul(den, den);
  const difference = polySub(polyMul(numerator, proposed.den), polyMul(proposed.num, denominator));
  const tests = permittedCells([difference, ...original.holes, ...proposed.holes], conditions);
  if (!tests.length) return 'The stated assumptions have no common real solution.';
  const mismatch = tests.find(cell => defined(original, cell) && defined(proposed, cell) && cell.signOf(difference));
  if (mismatch) return 'Incorrect derivative. The expressions differ at ' + witness(mismatch) + '.';
  const domain = tests.find(cell => defined(original, cell) !== defined(proposed, cell));
  if (domain) return 'The derivative agrees wherever both are defined. Their domains differ at ' + witness(domain) + '.';
  if (!tests.some(cell => defined(original, cell))) return 'The original function is undefined throughout the stated scope.';
  return conditions.length ? 'Correct derivative under the stated assumptions. The formula and real domain agree there.' :
    'Correct derivative. The formula and real domain agree.';
}

function determinant(matrix) {
  if (matrix.length === 1) return matrix[0][0];
  return matrix[0].reduce((total, c, j) => {
    const minor = matrix.slice(1).map(row => row.filter((_, k) => j !== k));
    const term = mul(c, determinant(minor));
    return j % 2 ? sub(total, term) : add(total, term);
  }, zero);
}
function squareMatrix(text) {
  const rows = text.trim().split(/;|\n/).map(row => row.trim().split(','));
  const n = rows.length;
  if (n > 4 || rows.some(row => row.length !== n)) throw new Error('Enter a square matrix from 1 × 1 to 4 × 4.');
  return rows.map(row => row.map(value => parse(value, false).num[0]));
}

function isSymmetric(matrix) {
  return matrix.every((row,i) => row.every((value,j) => sign(sub(value,matrix[j][i])) === 0));
}

function classifySymmetricMatrix(matrix) {
  const n = matrix.length;
  let singular = false;
  for (let set = 1; set < 2 ** n; set++) {
    const indices = Array.from({length: n}, (_,i) => i).filter(i => set & (1 << i));
    const minor = determinant(indices.map(i => indices.map(j => matrix[i][j])));
    if (sign(minor) < 0) return {kind:'indefinite-or-negative',indices,minor};
    if (sign(minor) === 0) singular = true;
  }
  return {kind:singular ? 'psd-singular' : 'positive-definite'};
}

function convexCheck(text) {
  const matrix = squareMatrix(text);
  if (!isSymmetric(matrix)) throw new Error('A Hessian block must be symmetric.');
  const result = classifySymmetricMatrix(matrix);
  if (result.kind === 'indefinite-or-negative') return 'Not positive semidefinite. The principal minor on indices ' +
    result.indices.map(i => i + 1).join(', ') + ' is ' + valueLabel(result.minor) + '.';
  return result.kind === 'psd-singular' ? 'Positive semidefinite and singular. This constant Hessian block is convex.' :
    'Positive definite. This constant Hessian block is strictly convex.';
}

function solvePositiveDefinite(A, B) {
  const width = A.length;
  const rows = A.map((row,i) => [...row,...B[i]]);
  for (let column = 0; column < width; column++) {
    const pivot = rows[column][column];
    rows[column] = rows[column].map(value => div(value,pivot));
    for (let row = 0; row < width; row++) {
      if (row === column) continue;
      const weight = rows[row][column];
      if (sign(weight)) rows[row] = rows[row].map((value,j) => sub(value,mul(weight,rows[column][j])));
    }
  }
  return rows.map(row => row.slice(width));
}

// For a symmetric [[A,B],[Bᵀ,D]], apply the positive-definite-leading-block
// identity only after checking A. Solve A X = B with exact fractions.
export function verifySchurComplement(source, leadingSize, proposed = '') {
  const matrix = squareMatrix(source), n = matrix.length;
  if (!isSymmetric(matrix)) throw new Error('The full block matrix must be symmetric.');
  if (!Number.isInteger(leadingSize) || leadingSize < 1 || leadingSize >= n) {
    throw new Error('Choose a leading block smaller than the full matrix.');
  }
  const A = matrix.slice(0,leadingSize).map(row => row.slice(0,leadingSize));
  const first = classifySymmetricMatrix(A);
  if (first.kind !== 'positive-definite') {
    return {verdict:'leading-block-condition',leadingBlock:first.kind,complement:null,agrees:null,
      summary:'The leading block must be positive definite for this Schur complement test. '+
        (first.kind==='psd-singular'?'The leading block is singular.':'The leading block has a negative principal minor.')};
  }
  const B = matrix.slice(0,leadingSize).map(row => row.slice(leadingSize));
  const D = matrix.slice(leadingSize).map(row => row.slice(leadingSize));
  const X = solvePositiveDefinite(A,B);
  const result = D.map((row,i) => row.map((value,j) =>
    sub(value,B.reduce((total,upper,k) => add(total,mul(upper[i],X[k][j])),zero))));
  const spectrum = classifySymmetricMatrix(result).kind;
  const complement = result.map(row => row.map(valueLabel));
  let agrees = null, difference = null;
  if (proposed.trim()) {
    const expected = squareMatrix(proposed);
    if (expected.length !== result.length) throw new Error('The proposed complement has the wrong size.');
    const row = result.findIndex((values,i) => values.some((value,j) => sign(sub(value,expected[i][j]))));
    agrees = row < 0;
    if (!agrees) {
      const column = result[row].findIndex((value,j) => sign(sub(value,expected[row][j])));
      difference={row:row+1,column:column+1,expected:complement[row][column],proposed:valueLabel(expected[row][column])};
    }
  }
  const start = agrees===true ? 'The proposed complement is exact. ' : difference ?
    'The proposed entry ('+difference.row+', '+difference.column+') is '+difference.proposed+' and the exact value is '+difference.expected+'. ' : '';
  const summary = start + 'D − BᵀA⁻¹B = [' + complement.map(row => row.join(', ')).join(' | ') + ']. ' +
    (spectrum==='positive-definite' ? 'The full block matrix is positive definite.' :
      spectrum==='psd-singular' ? 'The full block matrix is positive semidefinite and singular.' :
      'The full block matrix has a negative direction.');
  return {verdict:spectrum,leadingBlock:first.kind,complement,agrees,difference,summary};
}

function rowWitness(previous, next) {
  const readRow = row => row.split(',').map(value => parse(value, false).num[0]);
  const entries = previous.trim().split(/[;\n]/);
  const target = readRow(next);
  if (entries.length > 10 || target.length < 2 || target.length > 11) {
    throw new Error('Use up to 10 input rows and 10 variable coefficients plus a right-hand side.');
  }
  const source = entries.map(readRow);
  if (source.some(row => row.length !== target.length)) throw new Error('Each row needs the same number of entries.');
  const data = target.map((value, i) => [...source.map(row => row[i]), value]);
  const size = source.length;
  const pivots = [];
  for (let col = 0; col < size && pivots.length < data.length; col++) {
    const base = pivots.length;
    const selected = data.findIndex((row, i) => i >= base && sign(row[col]));
    if (selected < 0) continue;
    [data[base], data[selected]] = [data[selected], data[base]];
    const scale = data[base][col];
    data[base] = data[base].map(value => div(value, scale));
    for (let row = 0; row < data.length; row++) {
      if (row === base || !sign(data[row][col])) continue;
      const weight = data[row][col];
      data[row] = data[row].map((value, j) => sub(value, mul(weight, data[base][j])));
    }
    pivots.push(col);
  }
  if (data.some(row => row.slice(0, size).every(value => !sign(value)) && sign(row[size]))) {
    return 'Outside the row span. Those input rows cannot produce the proposed augmented row.';
  }
  const coefficients = Array(size).fill(zero);
  for (const [i, col] of pivots.entries()) coefficients[col] = data[i][size];
  const terms = coefficients.flatMap((c, i) => sign(c) ? ['(' + valueLabel(c) + ') × row ' + (i+1)] : []);
  return 'Exact row combination. ' + (terms.length ? terms.join(' + ') : 'All coefficients can be zero.') +
    ' This produces the proposed row, including the right-hand side.';
}

export function checkMath(mode, left, right, assumptions = '', leadingSize = 1) {
  if (mode === 'relation') return relationCheck(left, right, assumptions);
  if (mode === 'derivative') return derivativeCheck(left, right, assumptions);
  if (mode === 'convex') return convexCheck(left);
  if (mode === 'schur') return verifySchurComplement(left,leadingSize,right).summary;
  if (mode === 'row') return rowWitness(left, right);
  throw new Error('Unknown math check.');
}
