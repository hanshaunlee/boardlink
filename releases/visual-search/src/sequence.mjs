// Ordered intersection of two time-sorted hit lists. The deque keeps the
// strongest still-eligible first anchor at its head.
export function pairSequence(first, second, {min=.25,max=60}={}) {
  const output=[], eligible=[];
  let cursor=0,head=0;
  for (const last of second) {
    while (cursor<first.length && first[cursor].time<=last.time-min) {
      const item=first[cursor++];
      while (eligible.length>head && eligible.at(-1).score<=item.score) eligible.pop();
      eligible.push(item);
    }
    while(head<eligible.length && eligible[head].time<last.time-max) head++;
    if(head===eligible.length) continue;
    const earlier=eligible[head];
    const score=2*earlier.score*last.score/(earlier.score+last.score);
    output.push({...last,earlier,score});
  }
  return output;
}
