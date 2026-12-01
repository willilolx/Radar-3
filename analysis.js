/* Motor de análise técnica — Mercado Radar
 * Indicadores, swings (zigzag), Fibonacci, suporte/resistência e geração de sinal.
 * Ferramenta educacional: não constitui recomendação de investimento. */
(function (root) {
  'use strict';
  const last = (a) => a[a.length - 1];
  const nz = (x) => x !== null && x !== undefined && !Number.isNaN(x);

  function sma(v, p) {
    const out = new Array(v.length).fill(null);
    let sum = 0;
    for (let i = 0; i < v.length; i++) {
      sum += v[i];
      if (i >= p) sum -= v[i - p];
      if (i >= p - 1) out[i] = sum / p;
    }
    return out;
  }

  function ema(v, p) {
    const out = new Array(v.length).fill(null);
    const k = 2 / (p + 1);
    let prev = null, sum = 0, cnt = 0;
    for (let i = 0; i < v.length; i++) {
      const x = v[i];
      if (!nz(x)) continue;
      if (prev === null) {
        sum += x; cnt++;
        if (cnt === p) { prev = sum / p; out[i] = prev; }
      } else {
        prev = x * k + prev * (1 - k);
        out[i] = prev;
      }
    }
    return out;
  }

  function rsi(c, p = 14) {
    const out = new Array(c.length).fill(null);
    if (c.length <= p) return out;
    let g = 0, l = 0;
    for (let i = 1; i <= p; i++) { const d = c[i] - c[i - 1]; if (d >= 0) g += d; else l -= d; }
    g /= p; l /= p;
    out[p] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = p + 1; i < c.length; i++) {
      const d = c[i] - c[i - 1];
      g = (g * (p - 1) + (d > 0 ? d : 0)) / p;
      l = (l * (p - 1) + (d < 0 ? -d : 0)) / p;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  }

  function macd(c, f = 12, s = 26, sg = 9) {
    const ef = ema(c, f), es = ema(c, s);
    const line = c.map((_, i) => (nz(ef[i]) && nz(es[i]) ? ef[i] - es[i] : null));
    const signal = ema(line, sg);
    const hist = line.map((x, i) => (nz(x) && nz(signal[i]) ? x - signal[i] : null));
    return { line, signal, hist };
  }

  function atr(cs, p = 14) {
    const out = new Array(cs.length).fill(null);
    if (cs.length < p + 1) return out;
    const tr = cs.map((b, i) => (i === 0 ? b.h - b.l :
      Math.max(b.h - b.l, Math.abs(b.h - cs[i - 1].c), Math.abs(b.l - cs[i - 1].c))));
    let a = 0;
    for (let i = 0; i < p; i++) a += tr[i];
    a /= p; out[p - 1] = a;
    for (let i = p; i < cs.length; i++) { a = (a * (p - 1) + tr[i]) / p; out[i] = a; }
    return out;
  }

  function adx(cs, p = 14) {
    const n = cs.length, out = new Array(n).fill(null);
    if (n < 2 * p + 2) return out;
    const tr = [], pdm = [], mdm = [];
    for (let i = 1; i < n; i++) {
      const up = cs[i].h - cs[i - 1].h, dn = cs[i - 1].l - cs[i].l;
      pdm.push(up > dn && up > 0 ? up : 0);
      mdm.push(dn > up && dn > 0 ? dn : 0);
      tr.push(Math.max(cs[i].h - cs[i].l, Math.abs(cs[i].h - cs[i - 1].c), Math.abs(cs[i].l - cs[i - 1].c)));
    }
    let st = 0, sp = 0, sm = 0;
    for (let j = 0; j < p; j++) { st += tr[j]; sp += pdm[j]; sm += mdm[j]; }
    const dx = new Array(tr.length).fill(null);
    const calc = (j) => {
      const pd = 100 * sp / st, md = 100 * sm / st;
      dx[j] = pd + md === 0 ? 0 : 100 * Math.abs(pd - md) / (pd + md);
    };
    calc(p - 1);
    for (let j = p; j < tr.length; j++) {
      st = st - st / p + tr[j]; sp = sp - sp / p + pdm[j]; sm = sm - sm / p + mdm[j];
      calc(j);
    }
    let a = 0;
    for (let j = p - 1; j <= 2 * p - 2; j++) a += dx[j];
    a /= p; out[2 * p - 1] = a;
    for (let j = 2 * p - 1; j < tr.length; j++) { a = (a * (p - 1) + dx[j]) / p; out[j + 1] = a; }
    return out;
  }

  function bollinger(c, p = 20, k = 2) {
    const mid = sma(c, p);
    return c.map((_, i) => {
      if (!nz(mid[i])) return null;
      let s = 0;
      for (let j = i - p + 1; j <= i; j++) s += (c[j] - mid[i]) ** 2;
      const sd = Math.sqrt(s / p);
      return { mid: mid[i], up: mid[i] + k * sd, lo: mid[i] - k * sd };
    });
  }

  // ---------- Swings ----------
  function pivots(cs, n = 5) {
    const res = [];
    for (let i = n; i < cs.length - n; i++) {
      let hi = true, lo = true;
      for (let j = i - n; j <= i + n; j++) {
        if (j === i) continue;
        if (cs[j].h > cs[i].h) hi = false;
        if (cs[j].l < cs[i].l) lo = false;
      }
      if (hi) res.push({ i, type: 'H', price: cs[i].h });
      if (lo) res.push({ i, type: 'L', price: cs[i].l });
    }
    return res;
  }

  function zigzag(cs, piv) {
    const zz = [];
    for (const p of piv) {
      const l = last(zz);
      if (!l || l.type !== p.type) zz.push({ ...p });
      else if ((p.type === 'H' && p.price > l.price) || (p.type === 'L' && p.price < l.price)) zz[zz.length - 1] = { ...p };
    }
    if (!zz.length) return zz;
    const ext = (from, type) => {
      let best = null;
      for (let i = from; i < cs.length; i++) {
        const v = type === 'H' ? cs[i].h : cs[i].l;
        if (!best || (type === 'H' ? v > best.price : v < best.price)) best = { i, type, price: v, provisional: true };
      }
      return best;
    };
    let lp = last(zz);
    let start = lp.i + 1;
    const same = ext(start, lp.type);
    if (same && (lp.type === 'H' ? same.price > lp.price : same.price < lp.price)) {
      zz[zz.length - 1] = same; start = same.i + 1; lp = same;
    }
    const opp = ext(start, lp.type === 'H' ? 'L' : 'H');
    if (opp) zz.push(opp);
    return zz;
  }

  function srLevels(piv, tol) {
    const sorted = piv.map((p) => p.price).sort((a, b) => a - b);
    const groups = [];
    for (const price of sorted) {
      const g = last(groups);
      if (g && price - g.max <= tol) { g.sum += price; g.n++; g.max = price; }
      else groups.push({ sum: price, n: 1, max: price });
    }
    return groups.filter((g) => g.n >= 2).map((g) => ({ price: g.sum / g.n, touches: g.n }));
  }

  // ---------- Análise principal ----------
  const FIB_RET = [0.236, 0.382, 0.5, 0.618, 0.786];
  const FIB_EXT = [1.272, 1.618, 2.0];

  function analyze(cs) {
    if (!cs || cs.length < 60) return { ok: false, reason: 'Candles insuficientes (mínimo 60).' };
    const closes = cs.map((b) => b.c);
    const price = last(closes);
    const e20 = ema(closes, 20), e50 = ema(closes, 50), e200 = ema(closes, 200);
    const rs = rsi(closes), mc = macd(closes), at = atr(cs), ad = adx(cs), bb = bollinger(closes);
    const vAvg = sma(cs.map((b) => b.v || 0), 20);
    const A = last(at);
    if (!nz(A) || A <= 0) return { ok: false, reason: 'ATR indisponível.' };

    const li = cs.length - 1;
    const ind = {
      rsi: rs[li], macd: mc.line[li], signal: mc.signal[li], hist: mc.hist[li], histPrev: mc.hist[li - 1],
      atr: A, adx: ad[li], ema20: e20[li], ema50: e50[li], ema200: e200[li],
      bbUp: bb[li] && bb[li].up, bbLo: bb[li] && bb[li].lo,
    };

    const piv = pivots(cs, 5);
    const zz = zigzag(cs, piv);
    const levels = srLevels(piv, A * 0.6);

    // tendência
    const upT = ind.ema20 > ind.ema50 && price > ind.ema50 && (!nz(ind.ema200) || price > ind.ema200);
    const dnT = ind.ema20 < ind.ema50 && price < ind.ema50 && (!nz(ind.ema200) || price < ind.ema200);
    const trend = upT ? 'long' : dnT ? 'short' : 'side';
    const adxV = nz(ind.adx) ? ind.adx : 0;
    const highs = zz.filter((z) => z.type === 'H'), lows = zz.filter((z) => z.type === 'L');
    let structure = 'side';
    if (highs.length >= 2 && lows.length >= 2) {
      const hh = last(highs).price > highs[highs.length - 2].price, hl = last(lows).price > lows[lows.length - 2].price;
      if (hh && hl) structure = 'long'; else if (!hh && !hl) structure = 'short';
    }
    const trendInfo = {
      dir: trend, structure, adx: adxV,
      label: (trend === 'long' ? 'Alta' : trend === 'short' ? 'Baixa' : 'Lateral') +
        (trend !== 'side' ? (adxV > 25 ? ' forte' : adxV > 20 ? ' moderada' : ' fraca') : ''),
    };

    const setups = ['long', 'short'].map((d) => evaluate(d, { cs, zz, levels, ind, price, A, trendInfo, vAvg: last(vAvg), mc }));
    setups.sort((a, b) => b.score - a.score);
    const best = setups[0];
    const THRESH = 55;
    const signal = { dir: best.valid && best.score >= THRESH ? best.dir : 'wait', setup: best.valid ? best : null, all: setups };
    signal.confidence = signal.dir === 'wait' ? 'Baixa' : best.score >= 75 ? 'Alta' : best.score >= 65 ? 'Média-alta' : 'Média';

    return {
      ok: true, price, ind, trend: trendInfo, levels, zz, signal,
      series: { ema20: e20, ema50: e50, ema200: e200, rsi: rs, macd: mc, bb, vAvg },
      fib: best.valid ? { leg: best.leg, levels: best.fibLevels, ext: best.fibExt } : null,
    };
  }

  function evaluate(dir, ctx) {
    const { cs, zz, levels, ind, price, A, trendInfo } = ctx;
    const s = dir === 'long' ? 1 : -1;
    const why = [], warn = [];
    let score = 0;
    const name = dir === 'long' ? 'compra' : 'venda';

    // 1) tendência
    if (trendInfo.dir === dir) {
      const pts = trendInfo.adx > 25 ? 25 : trendInfo.adx > 20 ? 20 : 12;
      score += pts; why.push(`Tendência a favor (${trendInfo.label}; EMA20/50/200 alinhadas, ADX ${trendInfo.adx.toFixed(0)})`);
    } else if (trendInfo.dir !== 'side') { score -= 15; warn.push('Operação contra a tendência principal'); }
    if (trendInfo.structure === dir) { score += 10; why.push(dir === 'long' ? 'Estrutura de topos e fundos ascendentes' : 'Estrutura de topos e fundos descendentes'); }

    // 2) perna de Fibonacci
    const minMove = 3 * A;
    let leg = null;
    for (let k = zz.length - 2; k >= 0; k--) {
      const a = zz[k], b = zz[k + 1];
      const ok = dir === 'long' ? a.type === 'L' && b.type === 'H' : a.type === 'H' && b.type === 'L';
      if (ok && Math.abs(b.price - a.price) >= minMove) { leg = { a, b }; break; }
    }
    if (!leg) return { dir, valid: false, score: 0, why, warn: ['Sem perna de impulso relevante'] };
    const pa = leg.a.price, pb = leg.b.price, range = Math.abs(pb - pa);
    const lvl = (r) => pb - s * range * r;
    const ext = (e) => pa + s * range * e;
    if (s * (price - pa) <= 0) return { dir, valid: false, score: 0, why, warn: ['Preço rompeu a origem do impulso — estrutura invalidada'] };

    const pos = s * (pb - price) / range; // 0 = no extremo do impulso, 1 = origem
    const fibLevels = FIB_RET.map((r) => ({ r, price: lvl(r) }));
    const fibExt = FIB_EXT.map((e) => ({ r: e, price: ext(e) }));

    let entry, mode, modeText;
    if (pos >= 0.382 && pos <= 0.786) {
      entry = price; mode = 'market';
      modeText = `Preço na zona de retração (${(pos * 100).toFixed(1)}%)`;
      if (pos >= 0.5 && pos <= 0.65) { score += 20; why.push('Preço na zona de ouro de Fibonacci (50%–61,8%)'); }
      else { score += 12; why.push(`Preço em retração de ${(pos * 100).toFixed(1)}% do impulso`); }
    } else if (pos >= 0 && pos < 0.382) {
      entry = lvl(0.382); mode = 'limit'; score += 4;
      modeText = 'Pullback raso — aguardar recuo até 38,2%';
    } else if (pos < 0) {
      entry = pb; mode = 'limit'; score += 2;
      modeText = 'Acima do topo do impulso — aguardar reteste do rompimento';
      why.push('Rompimento da máxima anterior (continuação)');
    } else {
      entry = price; mode = 'market'; score -= 10;
      modeText = `Retração profunda (${(pos * 100).toFixed(1)}%) — risco maior`;
      warn.push('Retração acima de 78,6%: risco de reversão');
    }

    // stop e alvos
    let stop = dir === 'long'
      ? Math.min(entry - A, lvl(0.786) - 0.3 * A)
      : Math.max(entry + A, lvl(0.786) + 0.3 * A);
    let risk = Math.abs(entry - stop);
    const cand = [pb, ext(1.272), ext(1.618), ext(2.0)].filter((t) => s * (t - entry) >= risk * 1.0).sort((a, b) => s * (a - b));
    const targets = cand.slice(0, 3);
    const mult = [1.5, 2.5, 4];
    for (let i = 0; targets.length < 3 && i < mult.length; i++) {
      const t = entry + s * risk * mult[i];
      if (!targets.some((x) => Math.abs(x - t) < risk * 0.3)) targets.push(t);
    }
    targets.sort((a, b) => s * (a - b));
    targets.length = Math.min(targets.length, 3);
    const rr = targets.map((t) => Math.abs(t - entry) / risk);
    const rrMid = rr[Math.min(1, rr.length - 1)];
    if (rrMid >= 2.5) { score += 10; why.push(`Relação risco/retorno favorável (${rrMid.toFixed(1)}:1 no alvo 2)`); }
    else if (rrMid >= 1.8) score += 5;
    else if (rrMid < 1.2) { score -= 15; warn.push('Relação risco/retorno baixa'); }

    // 3) RSI
    const r = nz(ind.rsi) ? (dir === 'long' ? ind.rsi : 100 - ind.rsi) : 50;
    if (r > 70) { score -= 12; warn.push(`RSI ${ind.rsi.toFixed(0)} em extremo contrário à operação`); }
    else if (r >= 55) { score += 5; why.push(`RSI ${ind.rsi.toFixed(0)} com momentum a favor`); }
    else if (r >= 35) { score += 10; why.push(`RSI ${ind.rsi.toFixed(0)} em região de reentrada`); }
    else { score += 8; why.push(`RSI ${ind.rsi.toFixed(0)} em sobre-${dir === 'long' ? 'venda' : 'compra'} (possível exaustão)`); }

    // 4) MACD
    if (nz(ind.hist)) {
      if (s * ind.hist > 0) { score += 8; why.push(`MACD com histograma a favor da ${name}`); }
      if (nz(ind.histPrev) && s * (ind.hist - ind.histPrev) > 0) { score += 7; }
      const h = ctx.mc.hist;
      for (let i = h.length - 5; i < h.length - 1; i++) {
        if (nz(h[i]) && nz(h[i + 1]) && s * h[i] <= 0 && s * h[i + 1] > 0) { score += 5; why.push('Cruzamento recente do MACD a favor'); break; }
      }
    }

    // 5) Suporte/Resistência
    const near = levels.find((l) => Math.abs(l.price - entry) <= 0.8 * A && (dir === 'long' ? l.price <= entry + 0.3 * A : l.price >= entry - 0.3 * A));
    if (near) { score += 10; why.push(`Confluência com ${dir === 'long' ? 'suporte' : 'resistência'} em ${near.price.toFixed(2)} (${near.touches} toques)`); }
    const block = levels.filter((l) => s * (l.price - entry) > 0 && s * (l.price - targets[0]) < 0).sort((a, b) => s * (a.price - b.price))[0];
    if (block) { score -= 5; warn.push(`${dir === 'long' ? 'Resistência' : 'Suporte'} em ${block.price.toFixed(2)} antes do alvo 1`); }

    // 6) Volume
    const lastC = cs[cs.length - 1];
    if (ctx.vAvg > 0 && lastC.v > 1.3 * ctx.vAvg && s * (lastC.c - lastC.o) > 0) { score += 5; why.push('Volume acima da média confirmando o candle'); }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const active = mode === 'market';
    return {
      dir, valid: true, score, why, warn, leg, pos, entry, stop, targets, rr, risk, mode, modeText, fibLevels, fibExt,
      status: active ? 'Entrada ativa na zona' : 'Ordem limite — aguardar preço',
    };
  }

  const api = { sma, ema, rsi, macd, atr, adx, bollinger, pivots, zigzag, srLevels, analyze, FIB_RET, FIB_EXT };
  root.MI_ANALYSIS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
