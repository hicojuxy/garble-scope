import { encode, decode, transmit, receive, tolerance } from './sim.js';

const $ = (id) => document.getElementById(id);
const BAUDS = [4800, 9600, 19200, 38400, 57600, 115200, 230400];
const FIELDS = ['text', 'txBaud', 'rxBaud', 'txEnc', 'rxEnc', 'drift', 'parity', 'stop'];
const BASE = { text: '你好，胖胖 UART', txBaud: '115200', rxBaud: '115200', txEnc: 'utf-8', rxEnc: 'utf-8', drift: '0', parity: 'none', stop: '1' };
const PRESETS = [
  ['时钟慢了 6%', { drift: '-6' }],
  ['接收端设成 9600', { rxBaud: '9600' }],
  ['接收端快一倍', { txBaud: '9600', rxBaud: '19200' }],
  ['编码选错', { rxEnc: 'gbk' }],
  ['一切正常', {}],
];
const BIT = 26; // 每个发送位的像素宽
const PAD = 14;

for (const id of ['txBaud', 'rxBaud']) $(id).append(...BAUDS.map((b) => new Option(b, b)));

const read = () => Object.fromEntries(FIELDS.map((f) => [f, $(f).value]));
const write = (state) => {
  for (const f of FIELDS) {
    const el = $(f);
    const old = el.value;
    el.value = state[f];
    if (el.tagName === 'SELECT' && el.selectedIndex < 0) el.value = old; // 链接里的非法值
  }
};
const hex = (b) => b.toString(16).toUpperCase().padStart(2, '0');

let model;

function diagnose(s, m) {
  const { tx, rx, ratio, sent, got, tol } = m;
  if (!tx.frames.length) return '先在左边输入几个字。';
  const same = rx.length === tx.frames.length && rx.every((f, i) => f.byte === tx.frames[i].byte);
  const misread = rx.some((f) => f.samples.some((p) => !p.ok));
  if (same && !misread) {
    if (sent !== got) return `每个字节都收对了，波特率没问题。乱码来自编码：发送用 ${s.txEnc.toUpperCase()}，接收按 ${s.rxEnc.toUpperCase()} 解读。`;
    const off = Math.abs(ratio - 1) * tol.lastSample;
    return off < 0.005 ? '收发一致，每次采样都落在位的正中间。' : `还能正常接收。到停止位时，采样点已经偏了 ${off.toFixed(2)} 位，偏到 0.50 位就会读错。`;
  }
  if (same) return '字节碰巧都对，但已经有采样点落到了别的位上，换一段内容就可能出错。';
  const bad = rx.filter((f) => f.framingError).length;
  const errors = bad ? `其中 ${bad} 个的停止位读成了 0，芯片会报帧错误。` : '接收端没有报帧错误，所以程序不会察觉。';
  const count = `发了 ${tx.frames.length} 个字节，收到 ${rx.length} 个，`;
  if (ratio > 1.5) return `发送端的波特率是接收端的 ${ratio.toFixed(1)} 倍，读一位的时间里线上已经过去好几位。${count}${errors}`;
  if (ratio < 1 / 1.5) return `接收端的波特率是发送端的 ${(1 / ratio).toFixed(1)} 倍，同一位被反复读。${count}${errors}`;
  const k = rx.find((f) => f.samples.some((p) => !p.ok)).samples.findIndex((p) => !p.ok);
  const name = k === 0 ? '起始位' : k <= 8 ? `第 ${k} 个数据位` : k === 9 && s.parity !== 'none' ? '校验位' : '停止位';
  return `接收端${ratio > 1 ? '偏慢' : '偏快'}，误差逐位累积，到${name}时采样点已经滑到隔壁。${count}${errors}`;
}

function update() {
  const s = read();
  const opt = { parity: s.parity, stop: Number(s.stop) };
  const actual = s.rxBaud * (1 + s.drift / 100);
  const ratio = s.txBaud / actual;
  const tx = transmit(encode(s.text, s.txEnc), opt);
  const rx = receive(tx, ratio, opt);
  const tol = tolerance(s.parity);
  const got = decode(rx.map((f) => f.byte), s.rxEnc);
  model = { tx, rx, ratio, tol, got, sent: decode(tx.frames.map((f) => f.byte), s.txEnc) };

  $('received').textContent = got;
  $('driftValue').textContent = `${s.drift > 0 ? '+' : ''}${Number(s.drift).toFixed(1)}% ${Math.round(actual)}`;
  $('drift').setAttribute('aria-valuetext', `偏差 ${s.drift}%，实际 ${Math.round(actual)} 波特`);
  const at = (e) => {
    const drift = ((1 + e) * s.txBaud / s.rxBaud - 1) * 100;
    return `${Math.min(100, Math.max(0, (drift + 15) / 0.3))}%`;
  };
  $('drift').style.setProperty('--lo', at(tol.min));
  $('drift').style.setProperty('--hi', at(tol.max));
  $('diagnosis').textContent = diagnose(s, model);

  for (const [i, b] of [...$('presets').children].entries()) {
    const want = { ...BASE, ...PRESETS[i][1], text: s.text };
    b.setAttribute('aria-pressed', FIELDS.every((f) => want[f] === s[f]));
  }
  const end = Math.max(tx.levels.length, rx.at(-1)?.end ?? 0) + 1;
  $('spacer').style.width = `max(100%, ${end * BIT + PAD * 2}px)`;
  draw();
}

function draw() {
  const { tx, rx } = model;
  const box = $('scroller');
  const canvas = $('scope');
  const w = box.clientWidth;
  const h = 250;
  const dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
  }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  const x = (t) => PAD + t * BIT - box.scrollLeft;
  const seen = (a, b) => x(b) > -40 && x(a) < w + 40;
  const mono = getComputedStyle(document.documentElement).getPropertyValue('--mono');
  const HI = 78, LO = 142;
  c.textAlign = 'center';
  c.textBaseline = 'middle';

  // 发送端的位边界
  c.strokeStyle = '#294253';
  c.lineWidth = 1;
  c.beginPath();
  const first = Math.max(0, Math.floor((box.scrollLeft - PAD) / BIT));
  for (let i = first; x(i) < w; i++) { const p = Math.round(x(i)) + 0.5; c.moveTo(p, 52); c.lineTo(p, 188); }
  c.stroke();

  const block = (a, b, y, color, label, solid) => {
    const left = x(a) + 1.5, width = (b - a) * BIT - 3;
    c.strokeStyle = c.fillStyle = color;
    c.lineWidth = 1.5;
    if (solid) { c.globalAlpha = 0.16; c.fillRect(left, y, width, 26); c.globalAlpha = 1; }
    c.strokeRect(left, y, width, 26);
    c.font = `600 13px ${mono}`;
    if (c.measureText(label).width < width - 4) c.fillText(label, left + width / 2, y + 14);
  };

  for (const f of tx.frames) {
    if (!seen(f.start, f.end)) continue;
    const ch = f.byte > 0x20 && f.byte < 0x7f ? `  ${String.fromCharCode(f.byte)}` : '';
    block(f.start, f.end, 16, '#ffd23f', `0x${hex(f.byte)}${ch}`);
  }

  const lv = (i) => tx.levels[i] ?? 1;
  const y = (v) => (v ? HI : LO);
  c.strokeStyle = '#ffd23f';
  c.lineWidth = 2.5;
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(x(first), y(lv(first)));
  for (let i = first; x(i) < w; i++) { c.lineTo(x(i), y(lv(i))); c.lineTo(x(i + 1), y(lv(i))); }
  c.stroke();

  c.font = `12px ${mono}`;
  c.fillStyle = '#9db2bf';
  for (const f of tx.frames) {
    if (!seen(f.start, f.end)) continue;
    for (let i = f.start; i < f.end; i++) c.fillText(lv(i), x(i + 0.5), 162);
  }

  for (const f of rx) {
    if (!seen(f.start, f.end)) continue;
    const broken = f.framingError || f.parityError;
    // 快接收时下一帧会在本帧画完之前开始，所以只画到停止位采样点
    const last = f.samples.at(-1).t;
    block(f.start, last, 200, broken ? '#ff7a66' : '#5fd4e6', `0x${hex(f.byte)}${f.framingError ? ' 帧错误' : f.parityError ? ' 校验错' : ''}`, true);
    for (const p of f.samples) {
      const px = x(p.t), py = y(p.bit);
      c.strokeStyle = c.fillStyle = p.ok ? '#5fd4e6' : '#ff7a66';
      c.lineWidth = 1;
      c.globalAlpha = 0.55;
      c.beginPath(); c.moveTo(px, py); c.lineTo(px, 200); c.stroke();
      c.globalAlpha = 1;
      c.beginPath();
      if (p.ok) { c.arc(px, py, 4.5, 0, 7); c.fill(); } else {
        c.lineWidth = 2.5;
        c.moveTo(px - 4.5, py - 4.5); c.lineTo(px + 4.5, py + 4.5);
        c.moveTo(px + 4.5, py - 4.5); c.lineTo(px - 4.5, py + 4.5);
        c.stroke();
      }
    }
  }
}

for (const [name, patch] of PRESETS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = name;
  b.onclick = () => { write({ ...BASE, ...patch, text: $('text').value || BASE.text }); $('scroller').scrollLeft = 0; update(); };
  $('presets').append(b);
}
for (const f of FIELDS) $(f).addEventListener('input', update);
$('scroller').addEventListener('scroll', draw, { passive: true });
new ResizeObserver(draw).observe($('scroller'));

$('share').onclick = async () => {
  history.replaceState(null, '', `#${new URLSearchParams(read())}`);
  try {
    await navigator.clipboard.writeText(location.href);
    $('share').textContent = '已复制';
  } catch {
    $('share').textContent = '请从地址栏复制';
  }
  setTimeout(() => { $('share').textContent = '复制链接'; }, 1800);
};

const load = () => {
  const hash = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
  write({ ...BASE, drift: '-6', ...hash });
  update();
};
addEventListener('hashchange', load);
load();
