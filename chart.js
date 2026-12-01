/* Gráfico interativo em canvas: arrastar, zoom (pinça/roda/botões), cursor com OHLC,
 * camadas ligáveis (Fibonacci, tendência, S/R, volume, Bollinger, plano) e painéis RSI/MACD. */
(function (root) {
  'use strict';
  const nz = (x) => x !== null && x !== undefined && !Number.isNaN(x);

  function fmt(p) {
    if (!nz(p)) return '—';
    const a = Math.abs(p);
    if (a >= 1000) return p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (a >= 1) return p.toFixed(a >= 10 ? 2 : 3);
    if (a >= 0.01) return p.toFixed(4);
    return p.toFixed(8).replace(/0+$/, '');
  }

  function create(canvas, getCtx) {
    const st = { bars: 90, shift: 0, cross: null, lastLen: 0 };
    const ptrs = new Map();
    let drag = null, pinch = null, geom = null;

    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    function dims(layers) {
      const main = 270, sub = 76;
      const subs = (layers.rsi ? 1 : 0) + (layers.macd ? 1 : 0);
      return { main, sub, subs, H: 6 + main + subs * sub + 20 };
    }

    function draw() {
      const { cs, an, layers, tf } = getCtx();
      if (!cs || !cs.length) return;
      const css = getComputedStyle(document.documentElement);
      const C = (n) => css.getPropertyValue(n).trim();
      const dm = dims(layers);
      canvas.style.height = dm.H + 'px';
      const dpr = window.devicePixelRatio || 1;
      const W = canvas.clientWidth, H = dm.H;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const g = canvas.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.font = '10px ui-monospace, Menlo, monospace'; g.textBaseline = 'middle';

      // janela visível
      if (st.shift > 0 && cs.length > st.lastLen) st.shift += cs.length - st.lastLen; // mantém a posição ao chegar candle novo
      st.lastLen = cs.length;
      const n = clamp(Math.round(st.bars), 15, Math.max(15, Math.min(cs.length, 400)));
      st.bars = n;
      st.shift = clamp(Math.round(st.shift), 0, Math.max(0, cs.length - n));
      const end = cs.length - st.shift, start = Math.max(0, end - n);
      const data = cs.slice(start, end);
      const padR = 66, padT = 6, mainH = dm.main, plotW = W - padR;
      const cw = plotW / n, x = (i) => (i - start) * cw + cw / 2;
      geom = { start, end, cw, plotW, W, H, padT, mainH, dm };

      // faixa de preço
      const ok = an && an.ok, setup = ok && an.signal.setup && an.signal.dir !== 'wait' ? an.signal.setup : null;
      let lo = Math.min(...data.map((b) => b.l)), hi = Math.max(...data.map((b) => b.h));
      if (layers.plan && setup) { [setup.entry, setup.stop, setup.targets[0], setup.targets[1]].forEach((p) => { if (nz(p)) { lo = Math.min(lo, p); hi = Math.max(hi, p); } }); }
      if (layers.bb && ok) for (let i = start; i < end; i++) { const b = an.series.bb[i]; if (b) { lo = Math.min(lo, b.lo); hi = Math.max(hi, b.up); } }
      const mg = (hi - lo) * 0.06 || hi * 0.01; lo -= mg; hi += mg;
      const volH = layers.vol ? 38 : 0;
      const y = (p) => padT + (hi - p) / (hi - lo) * mainH;
      geom.y = y; geom.lo = lo; geom.hi = hi;

      // grade e eixo de preço
      g.strokeStyle = C('--grid'); g.fillStyle = C('--muted'); g.lineWidth = 1; g.textAlign = 'left';
      for (let k = 0; k <= 5; k++) {
        const p = lo + (hi - lo) * k / 5, yy = y(p);
        g.beginPath(); g.moveTo(0, yy); g.lineTo(plotW, yy); g.stroke();
        g.fillText(fmt(p), plotW + 4, yy);
      }

      // eixo de tempo (rodapé)
      const bottom = padT + mainH + dm.subs * dm.sub;
      const dt = (t) => { const d = new Date(t), p = (v) => String(v).padStart(2, '0'); return tf === '1d' || tf === '1w' ? `${p(d.getDate())}/${p(d.getMonth() + 1)}` : `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`; };
      g.fillStyle = C('--muted'); g.textAlign = 'center';
      const step = Math.max(1, Math.round(n / Math.max(2, Math.floor(plotW / 78))));
      for (let i = start; i < end; i += step) { if (x(i) > 30 && x(i) < plotW - 30) g.fillText(dt(cs[i].t), x(i), bottom + 11); }

      // área principal recortada
      g.save(); g.beginPath(); g.rect(0, padT, plotW, mainH); g.clip();

      // volume
      if (layers.vol) {
        const vMax = Math.max(...data.map((b) => b.v || 0), 1);
        data.forEach((b, j) => {
          g.fillStyle = b.c >= b.o ? C('--up-a') : C('--dn-a');
          const vh = (b.v || 0) / vMax * (volH - 4);
          g.fillRect(x(j + start) - cw * 0.35, padT + mainH - vh, Math.max(1, cw * 0.7), vh);
        });
      }

      // Bollinger
      if (layers.bb && ok) {
        g.lineWidth = 1; g.strokeStyle = C('--bb');
        ['up', 'lo'].forEach((k) => { g.beginPath(); let s = false; for (let i = start; i < end; i++) { const b = an.series.bb[i]; if (!b) continue; s ? g.lineTo(x(i), y(b[k])) : g.moveTo(x(i), y(b[k])); s = true; } g.stroke(); });
      }

      // tendência: EMAs + zigzag (estrutura)
      if (layers.trend && ok) {
        [['ema20', '--ema20'], ['ema50', '--ema50'], ['ema200', '--ema200']].forEach(([k, col]) => {
          g.strokeStyle = C(col); g.lineWidth = 1.3; g.beginPath(); let s = false;
          for (let i = start; i < end; i++) { const v = an.series[k][i]; if (v === null) { s = false; continue; } s ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v)); s = true; }
          g.stroke();
        });
        g.strokeStyle = C('--zz'); g.lineWidth = 1.2; g.setLineDash([3, 3]); g.beginPath();
        an.zz.forEach((p, k) => (k ? g.lineTo(x(p.i), y(p.price)) : g.moveTo(x(p.i), y(p.price)))); g.stroke(); g.setLineDash([]);
      }

      // suporte / resistência
      if (layers.sr && ok) {
        g.setLineDash([6, 4]); g.lineWidth = 1; g.strokeStyle = C('--sr');
        an.levels.slice(0, 10).forEach((l) => { if (l.price < lo || l.price > hi) return; g.beginPath(); g.moveTo(0, y(l.price)); g.lineTo(plotW, y(l.price)); g.stroke(); });
        g.setLineDash([]);
      }

      // Fibonacci
      if (layers.fib && ok && an.fib) {
        const best = an.signal.all.find((s) => s.valid), leg = best.leg;
        g.lineWidth = 1; g.setLineDash([2, 4]);
        an.fib.levels.forEach((l) => {
          const yy = y(l.price), gold = l.r === 0.5 || l.r === 0.618;
          g.strokeStyle = gold ? C('--fib-gold') : C('--fib'); g.fillStyle = g.strokeStyle;
          g.beginPath(); g.moveTo(0, yy); g.lineTo(plotW, yy); g.stroke();
          g.textAlign = 'left'; g.fillText((l.r * 100).toFixed(1) + '%', 4, yy - 6);
        });
        an.fib.ext.forEach((l) => {
          const yy = y(l.price); g.strokeStyle = C('--fib'); g.fillStyle = g.strokeStyle;
          g.beginPath(); g.moveTo(0, yy); g.lineTo(plotW, yy); g.stroke(); g.textAlign = 'left'; g.fillText('ext ' + l.r, 4, yy - 6);
        });
        g.setLineDash([]); g.strokeStyle = C('--fib'); g.lineWidth = 1.6; g.globalAlpha = 0.75;
        g.beginPath(); g.moveTo(x(leg.a.i), y(leg.a.price)); g.lineTo(x(leg.b.i), y(leg.b.price)); g.stroke(); g.globalAlpha = 1;
      }

      // candles
      data.forEach((b, j) => {
        const up = b.c >= b.o, col = up ? C('--up') : C('--dn'), cx = x(j + start);
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
        g.beginPath(); g.moveTo(cx, y(b.h)); g.lineTo(cx, y(b.l)); g.stroke();
        g.fillRect(cx - cw * 0.35, y(Math.max(b.o, b.c)), Math.max(1, cw * 0.7), Math.max(1, Math.abs(y(b.o) - y(b.c))));
      });
      g.restore();

      // plano: entrada, stop, alvos
      const tag = (price, label, col, dash) => {
        if (price < lo || price > hi) return;
        const yy = y(price); g.strokeStyle = col; g.lineWidth = 1.2; g.setLineDash(dash ? [5, 3] : []);
        g.beginPath(); g.moveTo(0, yy); g.lineTo(plotW, yy); g.stroke(); g.setLineDash([]);
        g.fillStyle = col; g.fillRect(plotW, yy - 8, padR, 16); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(label, plotW + 3, yy);
      };
      if (layers.plan && setup) {
        tag(setup.entry, 'E ' + fmt(setup.entry), C('--entry'), setup.mode === 'limit');
        tag(setup.stop, 'SL ' + fmt(setup.stop), C('--dn'), false);
        setup.targets.forEach((t, i) => tag(t, 'T' + (i + 1) + ' ' + fmt(t), C('--up'), true));
      }

      // preço atual
      const lastP = cs[cs.length - 1].c;
      if (lastP >= lo && lastP <= hi) {
        const yy = y(lastP); g.strokeStyle = C('--fg'); g.globalAlpha = 0.35; g.setLineDash([2, 3]);
        g.beginPath(); g.moveTo(0, yy); g.lineTo(plotW, yy); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
        g.fillStyle = C('--fg'); g.fillRect(plotW, yy - 8, padR, 16); g.fillStyle = C('--bg'); g.textAlign = 'left'; g.fillText(fmt(lastP), plotW + 3, yy);
      }

      // painéis RSI / MACD
      let py = padT + mainH, panelIdx = 0;
      const panel = (title, draw2) => {
        const top = py + 4, h = dm.sub - 8;
        g.strokeStyle = C('--line'); g.lineWidth = 1; g.beginPath(); g.moveTo(0, py + 0.5); g.lineTo(W, py + 0.5); g.stroke();
        g.save(); g.beginPath(); g.rect(0, top, plotW, h); g.clip(); draw2(top, h); g.restore();
        g.fillStyle = C('--muted'); g.textAlign = 'left'; g.fillText(title, 4, top + 7);
        py += dm.sub; panelIdx++;
      };
      const ci = st.cross ? clamp(start + Math.floor(st.cross.x / cw), start, end - 1) : end - 1;
      if (layers.rsi && ok) {
        const R = an.series.rsi;
        panel('RSI(14) ' + (nz(R[ci]) ? R[ci].toFixed(1) : ''), (top, h) => {
          const yy = (v) => top + (100 - v) / 100 * h;
          g.fillStyle = C('--grid'); g.fillRect(0, yy(70), plotW, yy(30) - yy(70));
          g.setLineDash([3, 3]); g.strokeStyle = C('--muted'); [30, 50, 70].forEach((v) => { g.beginPath(); g.moveTo(0, yy(v)); g.lineTo(plotW, yy(v)); g.stroke(); }); g.setLineDash([]);
          g.strokeStyle = C('--rsi'); g.lineWidth = 1.5; g.beginPath(); let s = false;
          for (let i = start; i < end; i++) { if (!nz(R[i])) continue; s ? g.lineTo(x(i), yy(R[i])) : g.moveTo(x(i), yy(R[i])); s = true; } g.stroke();
          g.fillStyle = C('--muted'); g.textAlign = 'left';[30, 70].forEach((v) => g.fillText(v, plotW + 4, yy(v)));
        });
      }
      if (layers.macd && ok) {
        const M = an.series.macd;
        panel('MACD ' + (nz(M.hist[ci]) ? M.hist[ci].toFixed(4) : ''), (top, h) => {
          let m = 0; for (let i = start; i < end; i++) [M.line[i], M.signal[i], M.hist[i]].forEach((v) => { if (nz(v)) m = Math.max(m, Math.abs(v)); });
          m = m || 1; const yy = (v) => top + h / 2 - v / m * (h / 2 - 2);
          g.strokeStyle = C('--muted'); g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, yy(0)); g.lineTo(plotW, yy(0)); g.stroke(); g.setLineDash([]);
          for (let i = start; i < end; i++) { const v = M.hist[i]; if (!nz(v)) continue; g.fillStyle = v >= 0 ? C('--up-a') : C('--dn-a'); g.fillRect(x(i) - cw * 0.35, Math.min(yy(0), yy(v)), Math.max(1, cw * 0.7), Math.abs(yy(v) - yy(0))); }
          [[M.line, '--ema20'], [M.signal, '--ema50']].forEach(([ser, col]) => { g.strokeStyle = C(col); g.lineWidth = 1.3; g.beginPath(); let s = false; for (let i = start; i < end; i++) { if (!nz(ser[i])) continue; s ? g.lineTo(x(i), yy(ser[i])) : g.moveTo(x(i), yy(ser[i])); s = true; } g.stroke(); });
        });
      }

      // cursor
      if (st.cross) {
        const b = cs[ci], cx = x(ci);
        g.strokeStyle = C('--fg'); g.globalAlpha = 0.5; g.lineWidth = 1; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(cx, padT); g.lineTo(cx, bottom); g.stroke();
        if (st.cross.y >= padT && st.cross.y <= padT + mainH) {
          g.beginPath(); g.moveTo(0, st.cross.y); g.lineTo(plotW, st.cross.y); g.stroke();
          g.setLineDash([]); g.globalAlpha = 1;
          const pr = hi - (st.cross.y - padT) / mainH * (hi - lo);
          g.fillStyle = C('--accent'); g.fillRect(plotW, st.cross.y - 8, padR, 16); g.fillStyle = '#14100a'; g.textAlign = 'left'; g.fillText(fmt(pr), plotW + 3, st.cross.y);
        }
        g.setLineDash([]); g.globalAlpha = 1;
        const chg = (b.c - b.o) / b.o * 100, txt = [`${dt(b.t)}`, `A ${fmt(b.o)}`, `Máx ${fmt(b.h)}`, `Mín ${fmt(b.l)}`, `F ${fmt(b.c)}`, `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`];
        const line = txt.join('  '); const tw = Math.min(plotW - 8, g.measureText(line).width + 12);
        g.fillStyle = C('--panel'); g.globalAlpha = 0.92; g.fillRect(4, padT + 2, tw, 18); g.globalAlpha = 1;
        g.fillStyle = chg >= 0 ? C('--up') : C('--dn'); g.textAlign = 'left'; g.fillText(line, 10, padT + 11);
      }
    }

    // ---------- interação ----------
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const dist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, pos(e));
      if (ptrs.size === 2) { pinch = { d0: dist(), bars0: st.bars }; drag = null; }
      else drag = { x: e.clientX, shift0: st.shift, moved: false, id: e.pointerType };
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = pos(e);
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, p);
      if (pinch && ptrs.size >= 2) { st.bars = pinch.bars0 * pinch.d0 / dist(); st.cross = null; draw(); return; }
      if (drag && ptrs.has(e.pointerId)) {
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 4) drag.moved = true;
        if (drag.moved && geom) { st.shift = drag.shift0 + dx / geom.cw; st.cross = null; draw(); }
      } else if (e.pointerType === 'mouse') { st.cross = p; draw(); }
    });
    const up = (e) => {
      const wasTap = drag && !drag.moved && ptrs.size === 1 && drag.id !== 'mouse';
      const p = pos(e); ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (wasTap) { st.cross = st.cross && Math.abs(st.cross.x - p.x) < 14 ? null : p; draw(); }
      if (ptrs.size === 0) drag = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); pinch = null; drag = null; });
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !ptrs.size) { st.cross = null; draw(); } });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); st.bars *= e.deltaY > 0 ? 1.12 : 0.89; draw(); }, { passive: false });
    canvas.addEventListener('dblclick', () => { reset(); });

    function zoom(f) { st.bars *= f; draw(); }
    function reset() { st.bars = 90; st.shift = 0; st.cross = null; draw(); }
    function jump(dir) { st.shift += dir * Math.round(st.bars * 0.5); draw(); }
    return { draw, zoom, reset, jump, state: st };
  }

  root.MI_CHART = { create, fmt };
})(typeof globalThis !== 'undefined' ? globalThis : this);
