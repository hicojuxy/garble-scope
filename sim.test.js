import test from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, transmit, receive, tolerance } from './sim.js';

const link = (text, ratio, o = {}) => receive(transmit(encode(text, 'utf-8'), o), ratio, o);
const text = (rx) => decode(rx.map((f) => f.byte), 'utf-8');

test('波特率一致时原样收到，覆盖全部字节', () => {
  const all = Array.from({ length: 256 }, (_, i) => i);
  for (const parity of ['none', 'even', 'odd']) for (const stop of [1, 2]) {
    const rx = receive(transmit(all, { parity, stop }), 1, { parity });
    assert.deepEqual(rx.map((f) => f.byte), all);
    assert.ok(rx.every((f) => !f.framingError && !f.parityError && f.samples.every((s) => s.ok)));
  }
});

test('容差以内正常，超出就出错', () => {
  const all = Array.from({ length: 256 }, (_, i) => i);
  for (const parity of ['none', 'even']) {
    const { min, max } = tolerance(parity);
    const good = (e) => receive(transmit(all, { parity }), 1 / (1 + e), { parity }).every((f, i) => f.byte === all[i] && f.samples.every((s) => s.ok));
    assert.ok(good(min + 0.001) && good(max - 0.001));
    assert.ok(!good(min - 0.001) && !good(max + 0.001));
  }
});

test('接收端快 12 倍时，一个字节会被拆成多个', () => {
  assert.ok(link('U', 9600 / 115200).length > 1);
});

test('接收端慢 12 倍时，多个字节会被并掉', () => {
  assert.ok(link('hello world', 12).length < 11);
});

test('GBK 编码与解码', () => {
  assert.deepEqual(encode('你好A', 'gbk'), [0xc4, 0xe3, 0xba, 0xc3, 0x41]);
  assert.equal(decode(encode('你好', 'gbk'), 'gbk'), '你好');
  assert.equal(decode(encode('你好', 'utf-8'), 'gbk'), '浣犲ソ');
  assert.equal(text(link('你好', 1)), '你好');
});
