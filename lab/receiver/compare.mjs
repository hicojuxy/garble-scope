import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { receive, transmit } from '../../sim.js';

const exe = fileURLToPath(new URL(process.platform === 'win32' ? './uart.exe' : './uart', import.meta.url));
const mode = {none:'N', even:'E', odd:'O'};
function run(input, args) {
  const p = spawnSync(exe, args.map(String), {input, encoding:'utf8', maxBuffer:2 ** 21});
  if (p.error) throw p.error;
  return p;
}
let comparisons = 0, frames = 0;
function check(wire, tx, rx, parity='none') {
  const p = run(wire.levels.join(''), [tx, rx, mode[parity]]);
  assert.equal(p.status, 0, p.stderr);
  const got = p.stdout.trim().split(/\r?\n/).filter(Boolean).map(line => line.split(',').map(Number));
  const expected = receive(wire, tx / rx, { parity }).map(f =>
    [f.start, f.byte, +f.framingError, +f.parityError, Math.floor(f.samples.at(-1).t)]);
  assert.deepEqual(got, expected, JSON.stringify({tx, rx, parity, length:wire.levels.length}));
  comparisons++;
  frames += got.length;
  return got;
}

// Byte 0x55, least significant bit first. Neither the wire nor expected row
// depends on transmit(). Columns: edge, byte, framing error, parity error, stop.
const raw = bits => ({levels:Array.from(bits,Number), frames:[]});
assert.deepEqual(check(raw('110101010101'), 9600, 9600), [[2,85,0,0,11]]);
assert.deepEqual(check(raw('110101010100'), 9600, 9600), [[2,85,1,0,11]]);
assert.deepEqual(check(raw('1101010101011'), 9600, 9600,'even'), [[2,85,0,1,12]]);
assert.deepEqual(check(raw('1101010101011'), 9600, 9600,'odd'), [[2,85,0,0,12]]);
assert.deepEqual(check(raw('111011111111'), 3, 1), []); // false start
assert.deepEqual(check(raw('111111'), 1, 1), []);
assert.deepEqual(check(raw('110'), 1, 1), [[2,255,0,0,11]]); // idle after trace

// Slow receiver. Its stop sample can land exactly on the next start bit.
// A second stop bit hides that framing error, not the shift of the sample.
for (const stop of [1,2]) {
  const pair = transmit([0x00, 0x55], {stop});
  const before = check(pair, 10000, 9501);
  const at = check(pair, 10000, 9500);
  const after = check(pair, 10000, 9499);
  assert.equal(before[0][4],11);
  assert.equal(at[0][4],12);
  assert.equal(after[0][4],12);
  assert.equal(at[0][2], stop === 1 ? 1 : 0);
  if (stop === 1) {
    assert.equal(at[1][0],12);       // the exact edge is eligible
    assert.notEqual(after[1]?.[0],12);
  }
}
const all = Array.from({length:256}, (_,i)=>i);
for (const parity of Object.keys(mode)) {
  for (const stop of [1,2]) {
    const wire = transmit(all,{parity,stop});
    const nominal = check(wire,115200,115200,parity);
    assert.deepEqual(nominal.map(row=>row[1]),all);
    assert.ok(nominal.every(r=>!r[2] && !r[3]));
    for (const rx of [8800,9400,9499,9500,9501,9600,10400,10555,10556,11200]) {
      check(wire,10000,rx,parity);
    }
    check(wire,9600,115200,parity);
    check(wire,115200,9600,parity);
    for (const other of Object.keys(mode)) if (other!==parity) check(wire,1,1,other);
  }
}
for (const [args,input] of [
  [[0,1,'N'],'10'],[[1,-1,'N'],'10'],[[1,1,'X'],'10'],[[1,1,'N'],'10x'],
  [[1,1,'N'],' '],[[1,1,'N'],'1'.repeat(65537)],[[100000001,1,'N'],'10'],[[],'1']
]) assert.equal(run(input,args).status,2);
assert.equal(run('1'.repeat(65536),[100000000,100000000,'N']).status,0);
console.log(comparisons+' traces matched, '+frames+' decoded frames. Input checks passed.');
