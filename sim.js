// UART 收发仿真。时间单位统一为“发送端的 1 个 bit”。

let gbkTable;
function gbkMap() {
  if (gbkTable) return gbkTable;
  gbkTable = new Map();
  const dec = new TextDecoder('gbk');
  for (let hi = 0x81; hi <= 0xfe; hi++) {
    for (let lo = 0x40; lo <= 0xfe; lo++) {
      if (lo === 0x7f) continue;
      const s = dec.decode(new Uint8Array([hi, lo]));
      if (s.length === 1 && s !== '\ufffd' && !gbkTable.has(s)) gbkTable.set(s, [hi, lo]);
    }
  }
  return gbkTable;
}

export function encode(text, encoding) {
  if (encoding !== 'gbk') return [...new TextEncoder().encode(text)];
  const map = gbkMap();
  return [...text].flatMap((c) => (c.charCodeAt(0) < 0x80 ? [c.charCodeAt(0)] : map.get(c) ?? [0x3f]));
}

export function decode(bytes, encoding) {
  const text = new TextDecoder(encoding, { ignoreBOM: true }).decode(new Uint8Array(bytes));
  // 控制字符换成可见符号，否则收到 0x00 时屏幕上什么都没有
  return text.replace(/[\x00-\x09\x0b-\x1f]/g, (c) => String.fromCharCode(0x2400 + c.charCodeAt(0))).replace(/\x7f/g, '␡');
}

const parityBit = (byte, parity) => {
  let ones = 0;
  for (let i = 0; i < 8; i++) ones += (byte >> i) & 1;
  return parity === 'even' ? ones & 1 : (ones & 1) ^ 1;
};

const LEAD = 2; // 首帧之前的空闲位

export function transmit(bytes, { parity = 'none', stop = 1 } = {}) {
  const levels = Array(LEAD).fill(1);
  const frames = bytes.map((byte) => {
    const start = levels.length;
    levels.push(0);
    for (let i = 0; i < 8; i++) levels.push((byte >> i) & 1); // 低位先发
    if (parity !== 'none') levels.push(parityBit(byte, parity));
    for (let i = 0; i < stop; i++) levels.push(1);
    return { byte, start, end: levels.length };
  });
  return { levels, frames };
}

// ratio = 发送波特率 / 接收波特率，也就是接收端一个 bit 有多长
export function receive({ levels, frames }, ratio, { parity = 'none' } = {}) {
  const level = (t) => levels[Math.floor(t)] ?? 1;
  const starts = new Set(frames.map((f) => f.start));
  const count = parity === 'none' ? 10 : 11; // 起始 + 数据 + 校验 + 停止
  const out = [];
  let free = 0;
  for (let edge = 1; edge < levels.length; edge++) {
    if (edge < free || levels[edge] !== 0 || levels[edge - 1] !== 1) continue;
    if (level(edge + ratio / 2) === 1) continue; // 毛刺，不是起始位
    const synced = starts.has(edge);
    const samples = Array.from({ length: count }, (_, k) => {
      const t = edge + (k + 0.5) * ratio;
      return { t, bit: level(t), ok: synced && Math.floor(t) === edge + k };
    });
    let byte = 0;
    for (let i = 0; i < 8; i++) byte |= samples[i + 1].bit << i;
    const last = samples[count - 1];
    out.push({
      byte, samples, synced, start: edge, end: edge + count * ratio,
      framingError: last.bit === 0,
      parityError: parity !== 'none' && samples[9].bit !== parityBit(byte, parity),
    });
    free = last.t; // 停止位采样后才开始找下一个下降沿
  }
  return out;
}

// 接收波特率相对发送端允许的偏差（只考虑中点单次采样的理想接收器）
export function tolerance(parity) {
  const n = parity === 'none' ? 9.5 : 10.5;
  return { min: 1 / (1 + 0.5 / n) - 1, max: 1 / (1 - 0.5 / n) - 1, lastSample: n };
}
