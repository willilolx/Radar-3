(function () {
  'use strict';
  const A = MI_ANALYSIS, D = MI_DATA, CH = MI_CHART, $ = (id) => document.getElementById(id);
  const nz = (x) => x !== null && x !== undefined && !Number.isNaN(x);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };

  const MK = { all: 'Todos', crypto: 'Cripto', b3: 'B3', us: 'EUA' };
  const LAYERS = [
    ['plan', 'Entrada/Alvos'], ['fib', 'Fibonacci'], ['trend', 'Tendência'], ['sr', 'Suporte/Resist.'],
    ['vol', 'Volume'], ['bb', 'Bollinger'], ['rsi', 'RSI'], ['macd', 'MACD'],
  ];
  const OLD_DEFAULT = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'PETR4', 'VALE3', 'ITUB4', 'MGLU3', 'AAPL', 'NVDA', 'MSFT', 'TSLA'];

  const state = {
    mkt: store.get('mkt', 'all'), tf: store.get('tf', '1h'), dtf: '1h',
    layers: store.get('layers', { plan: true, fib: true, trend: true, sr: true, vol: true }),
    cfg: Object.assign({ demo: false, brapiToken: '', twelveKey: '', poll: 60, notif: false, light: false, watch: D.DEFAULT_WATCHLIST }, store.get('cfg', {})),
    candles: {}, an: {}, err: {}, loading: {}, unsubs: [], dsub: null, open: null, run: 0, lastDir: store.get('lastDir', {}),
  };
  if (!D.TF[state.tf]) state.tf = '1h';
  // migração: quem nunca personalizou a lista recebe a lista ampliada
  if (store.get('wlver', 0) < 2) {
    const w = state.cfg.watch;
    if (!w || (w.length === OLD_DEFAULT.length && w.every((x) => OLD_DEFAULT.includes(x.s)))) state.cfg.watch = D.DEFAULT_WATCHLIST;
    store.set('cfg', state.cfg); store.set('wlver', 2);
  }

  const key = (it, tf) => it.s + '|' + (tf || state.tf);
  const fmt = (p) => {
    if (!nz(p)) return '—';
    const a = Math.abs(p);
    return a >= 1 ? p.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: a >= 10 ? 2 : 3 }) : CH.fmt(p).replace('.', ',');
  };
  const quote = (it) => (it.m === 'b3' || /BRL$/.test(it.s) ? 'R$ ' : /BTC$/.test(it.s) && it.m === 'crypto' ? '₿ ' : '$ ');
  const disp = (it) => {
    if (it.m !== 'crypto') return it.s;
    const m = it.s.match(/^(.+?)(USDT|BRL|BTC)$/);
    return m ? (m[2] === 'USDT' ? m[1] : `${m[1]}/${m[2]}`) : it.s;
  };
  const dirLabel = (d) => (d === 'long' ? 'COMPRA' : d === 'short' ? 'VENDA' : 'AGUARDAR');
  const pct = (a, b) => ((a - b) / b * 100);

  function applyTheme() { document.documentElement.dataset.theme = state.cfg.light ? 'light' : 'dark'; }

  function renderChips() {
    $('mkts').innerHTML = Object.entries(MK).map(([k, v]) => `<button class="chip ${state.mkt === k ? 'on' : ''}" data-m="${k}">${v}</button>`).join('');
    $('tfs').innerHTML = Object.keys(D.TF).map((k) => `<button class="chip ${state.tf === k ? 'on' : ''}" data-t="${k}">${k}</button>`).join('');
  }

  function items() { return state.cfg.watch.filter((i) => state.mkt === 'all' || i.m === state.mkt); }

  // ---------- lista ----------
  function renderList() {
    const its = items();
    if (!its.length) { $('list').innerHTML = '<div class="empty">Nenhum ativo. Adicione em Configurações.</div>'; return; }
    const rank = (it) => { const a = state.an[key(it)]; return a && a.ok && a.signal.setup && a.signal.dir !== 'wait' ? a.signal.setup.score : -1; };
    const sorted = [...its].sort((a, b) => rank(b) - rank(a));
    $('list').innerHTML = sorted.map((it) => {
      const k = key(it), a = state.an[k], e = state.err[k];
      const price = a && a.ok ? a.price : null;
      let body = '';
      if (e) body = `<div class="err">${e}</div>`;
      else if (!a) body = `<div class="meta">${state.loading[k] ? 'Carregando…' : '—'}</div>`;
      else if (!a.ok) body = `<div class="meta">${a.reason}</div>`;
      else {
        const s = a.signal, st = s.setup, act = s.dir !== 'wait';
        body = `<div class="hd" style="margin-top:8px"><span class="badge ${s.dir}">${dirLabel(s.dir)}</span><span class="meta" style="margin:0">Tendência: ${a.trend.label}</span></div>`;
        if (act) {
          body += `<div class="lv"><div class="e">Entrada<b>${fmt(st.entry)}</b></div><div class="s">Stop<b>${fmt(st.stop)}</b></div><div class="t">Alvo 1<b>${fmt(st.targets[0])}</b></div><div class="t">Alvo 2<b>${fmt(st.targets[1] ?? st.targets[0])}</b></div></div>
          <div class="meta"><span>${st.status}</span><span>R:R ${(st.rr[1] || st.rr[0]).toFixed(1)}:1</span><span>Confiança ${s.confidence} (${st.score})</span></div>
          <div class="score"><i style="width:${st.score}%"></i></div>`;
        } else body += `<div class="meta">Sem setup com confluência suficiente. RSI ${nz(a.ind.rsi) ? a.ind.rsi.toFixed(0) : '—'} · ADX ${nz(a.ind.adx) ? a.ind.adx.toFixed(0) : '—'}</div>`;
      }
      return `<button class="card" data-s="${it.s}"><div class="hd"><div><span class="sym">${disp(it)}</span><span class="mkt">${MK[it.m]}</span><div class="name">${it.n || ''}</div></div><div class="px">${price ? quote(it) + fmt(price) : ''}</div></div>${body}</button>`;
    }).join('');
  }

  // ---------- dados ----------
  async function load(it, tf) {
    tf = tf || state.tf; const k = key(it, tf); state.loading[k] = true;
    try {
      state.candles[k] = await D.getCandles(it, tf, state.cfg);
      state.err[k] = null; recompute(it, tf);
    } catch (e) {
      state.err[k] = `Falha ao carregar ${it.s}: ${e.message}` + (it.m === 'us' && !state.cfg.twelveKey && !state.cfg.demo ? ' — configure a chave Twelve Data.' : '');
    } finally { state.loading[k] = false; }
  }

  function recompute(it, tf) {
    const k = key(it, tf), cs = state.candles[k];
    state.an[k] = A.analyze(cs);
    const a = state.an[k];
    if (a.ok && tf === state.tf) {
      const d = a.signal.dir, p = state.lastDir[k];
      if (d !== 'wait' && p !== undefined && p !== d && a.signal.setup.score >= 65) notify(it, a);
      state.lastDir[k] = d;
    }
  }
  setInterval(() => store.set('lastDir', state.lastDir), 15000);

  function notify(it, a) {
    if (!state.cfg.notif || !('Notification' in window) || Notification.permission !== 'granted') return;
    const s = a.signal.setup;
    const body = `${dirLabel(a.signal.dir)} · Entrada ${fmt(s.entry)} · Stop ${fmt(s.stop)} · Alvo ${fmt(s.targets[0])}`;
    try { navigator.serviceWorker.ready.then((r) => r.showNotification(`${disp(it)} (${state.tf})`, { body, tag: it.s })); } catch (e) { new Notification(it.s, { body }); }
  }

  function setStatus(txt, on) { $('status').textContent = txt; $('dot').className = 'dot' + (on ? '' : ' off'); }

  let rt = null;
  function scheduleRender() {
    if (rt) return;
    rt = setTimeout(() => { rt = null; renderList(); if (state.open) renderDetail(); }, 700);
  }

  const throttle = {};
  function onTick(it, tf, c) {
    const k = key(it, tf), cs = state.candles[k]; if (!cs || !cs.length) return;
    const l = cs[cs.length - 1];
    if (c.t === l.t) cs[cs.length - 1] = c;
    else if (c.t > l.t) { cs.push(c); if (cs.length > 600) cs.shift(); }
    else return;
    const now = Date.now();
    if (throttle[k] && now - throttle[k] < 1500 && !c.closed) return;
    throttle[k] = now; recompute(it, tf); scheduleRender();
  }

  function stopAll() { state.unsubs.forEach((f) => f()); state.unsubs = []; }

  async function start() {
    const id = ++state.run;
    stopAll(); setStatus('carregando…', false);
    const its = items();
    renderList();
    await Promise.all(its.map((it) => load(it)));
    if (id !== state.run) return;
    renderList();
    const bySym = Object.fromEntries(its.map((i) => [i.s, i]));
    if (state.cfg.demo) {
      its.forEach((it) => state.unsubs.push(D.subscribeDemo((c) => onTick(it, state.tf, c), () => (state.candles[key(it)] || []).slice(-1)[0])));
    } else {
      const cr = its.filter((i) => i.m === 'crypto').map((i) => i.s);
      state.unsubs.push(D.subscribeCryptoMulti(cr, state.tf, (sym, c) => bySym[sym] && onTick(bySym[sym], state.tf, c)));
      its.filter((i) => i.m !== 'crypto').forEach((it) => state.unsubs.push(D.subscribePoll(async () => { await load(it); scheduleRender(); }, Math.max(15, +state.cfg.poll || 60))));
    }
    const hasErr = its.some((i) => state.err[key(i)]);
    setStatus(state.cfg.demo ? 'demo' : hasErr ? 'parcial' : 'ao vivo', !hasErr || state.cfg.demo);
  }

  // ---------- detalhe ----------
  const chart = CH.create($('cv'), () => {
    const it = state.cfg.watch.find((i) => i.s === state.open), k = it && key(it, state.dtf);
    return { cs: k && state.candles[k], an: k && state.an[k], layers: state.layers, tf: state.dtf };
  });

  function renderDTfs() { $('dTfs').innerHTML = Object.keys(D.TF).map((k) => `<button class="chip ${state.dtf === k ? 'on' : ''}" data-t="${k}">${k}</button>`).join(''); }
  function renderLayers() {
    $('dLayers').innerHTML = LAYERS.map(([k, v]) => `<button class="chip lay ${state.layers[k] ? 'on' : ''}" data-l="${k}">${v}</button>`).join('');
    const lg = { plan: '<span><i style="background:var(--entry)"></i>Entrada</span><span><i style="background:var(--dn)"></i>Stop</span><span><i style="background:var(--up)"></i>Alvos</span>',
      fib: '<span><i style="background:var(--fib-gold)"></i>Fibonacci</span>', sr: '<span><i style="background:var(--sr)"></i>Suporte/Resist.</span>',
      trend: '<span><i style="background:var(--ema20)"></i>EMA20</span><span><i style="background:var(--ema50)"></i>EMA50</span><span><i style="background:var(--ema200)"></i>EMA200</span><span><i style="background:var(--zz)"></i>Estrutura</span>',
      bb: '<span><i style="background:var(--bb)"></i>Bollinger</span>', rsi: '<span><i style="background:var(--rsi)"></i>RSI</span>', macd: '<span><i style="background:var(--ema20)"></i>MACD</span><span><i style="background:var(--ema50)"></i>Sinal</span>', vol: '' };
    $('legend').innerHTML = LAYERS.filter(([k]) => state.layers[k]).map(([k]) => lg[k]).join('');
  }

  function dUnsub() { if (state.dsub) { state.dsub(); state.dsub = null; } }
  function detailSub(it) {
    dUnsub();
    if (state.dtf === state.tf) return; // a lista já mantém este tempo atualizado
    const tf = state.dtf;
    if (state.cfg.demo) state.dsub = D.subscribeDemo((c) => onTick(it, tf, c), () => (state.candles[key(it, tf)] || []).slice(-1)[0]);
    else if (it.m === 'crypto') state.dsub = D.subscribeCryptoMulti([it.s], tf, (s, c) => onTick(it, tf, c));
    else state.dsub = D.subscribePoll(async () => { await load(it, tf); scheduleRender(); }, Math.max(15, +state.cfg.poll || 60));
  }

  async function ensureDetail() {
    const it = state.cfg.watch.find((i) => i.s === state.open); if (!it) return;
    const tf = state.dtf, k = key(it, tf);
    if (!state.candles[k]) { renderDetail(); await load(it, tf); }
    if (state.open === it.s && state.dtf === tf) { detailSub(it); renderDetail(); }
  }

  function openDetail(sym) {
    state.open = sym; state.dtf = state.tf; chart.reset();
    $('detail').classList.add('open'); $('detail').setAttribute('aria-hidden', 'false'); $('detail').scrollTop = 0;
    renderDTfs(); renderLayers(); history.pushState({ d: 1 }, ''); ensureDetail();
  }
  function closeDetail() { state.open = null; dUnsub(); $('detail').classList.remove('open'); $('detail').setAttribute('aria-hidden', 'true'); }

  const sec = (title, inner) => `<h3>${title}</h3><div class="sec">${inner}</div>`;
  const tag = (t, c) => `<span class="tag ${c}">${t}</span>`;

  function sections(it, a, cs) {
    const out = [], s = a.signal, st = s.setup, q = quote(it), i = a.ind, L = state.layers;
    const price = a.price;
    if (L.plan) {
      if (st && s.dir !== 'wait') {
        out.push(`<h3>Plano da operação — ${dirLabel(s.dir).toLowerCase()}</h3><div class="plan">
          <div class="e">Entrada (${st.mode === 'limit' ? 'limite' : 'a mercado'})<b>${q}${fmt(st.entry)}</b><small>${st.modeText}</small></div>
          <div class="s">Stop loss<b>${q}${fmt(st.stop)}</b><small>Risco ${(st.risk / st.entry * 100).toFixed(2)}% do preço</small></div>
          ${st.targets.map((t, n) => `<div class="t">Alvo ${n + 1}<b>${q}${fmt(t)}</b><small>R:R ${st.rr[n].toFixed(1)}:1 · ${pct(t, st.entry).toFixed(2)}%</small></div>`).join('')}
          <div>Confiança<b>${s.confidence}</b><small>Pontuação ${st.score}/100</small></div></div>
          <div class="hint" style="margin-top:8px">Sugestão: realize parte no Alvo 1 e mova o stop para a entrada. Arrisque pouco por operação (ex.: 1% do capital).</div>
          <h3>Por que este sinal</h3><ul class="why">${st.why.map((w) => `<li class="g">${w}</li>`).join('')}${st.warn.map((w) => `<li class="w">${w}</li>`).join('')}</ul>`);
      } else {
        const alt = s.all.filter((x) => x.valid)[0];
        out.push(`<h3>Sem entrada no momento</h3><ul class="why"><li>Nenhuma direção atingiu a confluência mínima (55 pontos).</li>${alt ? `<li>Melhor candidata: ${dirLabel(alt.dir).toLowerCase()} com ${alt.score} pontos. ${alt.modeText}</li>` : ''}${(alt ? alt.warn : []).map((w) => `<li class="w">${w}</li>`).join('')}</ul>`);
      }
    }
    if (L.fib) {
      const best = s.all.find((x) => x.valid);
      if (!best) out.push(sec('Fibonacci', '<p>Sem perna de impulso relevante no período (movimento mínimo de 3× ATR). Tente outro tempo gráfico.</p>'));
      else {
        const dirT = best.dir === 'long' ? 'alta' : 'baixa', pa = best.leg.a.price, pb = best.leg.b.price;
        const near = best.fibLevels.reduce((m, l) => (Math.abs(l.price - price) < Math.abs(m.price - price) ? l : m));
        out.push(sec('Fibonacci', `<p>Impulso de <b>${dirT}</b>: ${q}${fmt(pa)} → ${q}${fmt(pb)}. O preço está em <b>${(best.pos * 100).toFixed(1)}%</b> de retração.</p>
          <table class="fibt">${best.fibLevels.map((l) => `<tr class="${l.r === near.r ? 'hl' : ''} ${l.r === 0.5 || l.r === 0.618 ? 'gold' : ''}"><td>Retração ${(l.r * 100).toFixed(1)}%</td><td>${q}${fmt(l.price)}</td></tr>`).join('')}
          ${best.fibExt.map((l) => `<tr><td>Extensão ${l.r}</td><td>${q}${fmt(l.price)}</td></tr>`).join('')}</table>
          <p class="hint">A zona de ouro (50%–61,8%) é onde a correção costuma terminar em tendências saudáveis. Perder 78,6% enfraquece a estrutura; perder a origem (${q}${fmt(pa)}) invalida o impulso.</p>`));
      }
    }
    if (L.trend) {
      const e = (n, v) => (nz(v) ? `${n} ${fmt(v)} ${price > v ? tag('preço acima', 'g') : tag('preço abaixo', 'r')}` : '');
      out.push(sec('Tendência', `<p><b>${a.trend.label}</b> · estrutura de topos e fundos: <b>${{ long: 'ascendente', short: 'descendente', side: 'mista' }[a.trend.structure]}</b>.</p>
        <p>${e('EMA 20', i.ema20)}</p><p>${e('EMA 50', i.ema50)}</p><p>${e('EMA 200', i.ema200)}</p>
        <p>ADX ${nz(i.adx) ? i.adx.toFixed(1) : '—'}: ${!nz(i.adx) ? '' : i.adx > 25 ? 'tendência forte' : i.adx > 20 ? 'tendência moderada' : 'mercado sem direção clara (lateral)'}.</p>`));
    }
    if (L.sr) {
      const near = [...a.levels].sort((x, y) => Math.abs(x.price - price) - Math.abs(y.price - price)).slice(0, 6).sort((x, y) => y.price - x.price);
      out.push(sec('Suportes e resistências', near.length ? near.map((l) => `<p>${q}${fmt(l.price)} — ${l.price < price ? tag('suporte', 'g') : tag('resistência', 'r')} ${l.touches} toques · ${pct(l.price, price).toFixed(2)}%</p>`).join('') : '<p>Nenhum nível com 2+ toques neste período.</p>'));
    }
    if (L.rsi) {
      const r = i.rsi;
      out.push(sec('RSI (14)', `<p><b>${nz(r) ? r.toFixed(1) : '—'}</b> ${!nz(r) ? '' : r >= 70 ? tag('sobrecomprado', 'r') + 'risco de correção; evite comprar esticado.' : r <= 30 ? tag('sobrevendido', 'g') + 'possível exaustão de queda.' : r >= 55 ? tag('momentum comprador', 'g') : r <= 45 ? tag('momentum vendedor', 'r') : tag('neutro', 'n')}</p>`));
    }
    if (L.macd) {
      out.push(sec('MACD (12, 26, 9)', `<p>Linha ${nz(i.macd) ? i.macd.toFixed(4) : '—'} · Sinal ${nz(i.signal) ? i.signal.toFixed(4) : '—'} · Histograma <b>${nz(i.hist) ? i.hist.toFixed(4) : '—'}</b></p>
        <p>${nz(i.hist) ? (i.hist > 0 ? tag('histograma positivo', 'g') : tag('histograma negativo', 'r')) : ''} ${nz(i.hist) && nz(i.histPrev) ? (i.hist > i.histPrev ? 'momentum ganhando força para cima.' : 'momentum perdendo força para cima.') : ''}</p>`));
    }
    if (L.vol) {
      const va = a.series.vAvg[a.series.vAvg.length - 1], v = cs[cs.length - 1].v;
      out.push(sec('Volume', nz(va) && va > 0 ? `<p>Último candle: <b>${(v / va).toFixed(2)}×</b> a média de 20 períodos ${v > 1.3 * va ? tag('volume alto', 'g') : v < 0.6 * va ? tag('volume fraco', 'r') : tag('normal', 'n')}</p><p class="hint">O candle em formação costuma ter volume parcial.</p>` : '<p>Sem dados de volume.</p>'));
    }
    if (L.bb) {
      const b = a.series.bb[a.series.bb.length - 1];
      out.push(sec('Bandas de Bollinger (20, 2)', b ? `<p>Superior ${fmt(b.up)} · Média ${fmt(b.mid)} · Inferior ${fmt(b.lo)}</p><p>Posição do preço na banda: <b>${((price - b.lo) / (b.up - b.lo) * 100).toFixed(0)}%</b> ${price > b.up ? tag('acima da banda', 'r') : price < b.lo ? tag('abaixo da banda', 'g') : tag('dentro', 'n')}</p>` : '<p>Dados insuficientes.</p>'));
    }
    if (!Object.values(L).some(Boolean)) out.push('<div class="empty">Selecione uma ou mais análises acima para ver a leitura.</div>');
    return out.join('');
  }

  let lastBody = '';
  function renderDetail() {
    const it = state.cfg.watch.find((i) => i.s === state.open); if (!it) return;
    const k = key(it, state.dtf), a = state.an[k], cs = state.candles[k] || [];
    $('dTitle').textContent = `${disp(it)} · ${state.dtf}`;
    const s = a && a.ok ? a.signal : null;
    $('dBadge').className = 'badge ' + (s ? s.dir : 'wait'); $('dBadge').textContent = s ? dirLabel(s.dir) : '—';
    $('cvMsg').textContent = cs.length ? '' : (state.err[k] || 'Carregando…');
    if (cs.length) chart.draw();
    let html;
    if (!a || !a.ok) html = `<div class="empty">${(a && a.reason) || state.err[k] || 'Carregando…'}</div>`;
    else html = sections(it, a, cs);
    if (html !== lastBody) { $('dBody').innerHTML = html; lastBody = html; }
  }

  // ---------- configurações ----------
  function fillAdd(watchSyms) {
    const have = new Set(watchSyms);
    $('cAdd').innerHTML = D.EXTRA_CRYPTO.filter((x) => !have.has(x.s)).map((x) => `<option value="${x.s}">${x.s} — ${x.n}</option>`).join('') || '<option value="">(todos já adicionados)</option>';
  }
  const wlSyms = () => $('cWl').value.split('\n').map((l) => l.split(',')[0].trim().toUpperCase()).filter(Boolean);
  function openCfg() {
    const c = state.cfg;
    $('cDemo').checked = c.demo; $('cBrapi').value = c.brapiToken; $('cTd').value = c.twelveKey;
    $('cWl').value = c.watch.map((w) => `${w.s},${w.m}`).join('\n'); $('cPoll').value = c.poll;
    $('cNotif').checked = c.notif; $('cLight').checked = c.light; fillAdd(c.watch.map((w) => w.s)); $('cfg').showModal();
  }
  async function saveCfg() {
    const all = [...D.DEFAULT_WATCHLIST, ...D.EXTRA_CRYPTO];
    const seen = new Set();
    const watch = $('cWl').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const [s, m] = l.split(',').map((x) => x.trim()); const sym = (s || '').toUpperCase();
      const known = all.find((d) => d.s === sym);
      const guess = /(USDT|BRL|BTC|FDUSD|USDC)$/.test(sym) ? 'crypto' : /\d$/.test(sym) ? 'b3' : 'us';
      return { s: sym, m: ['crypto', 'b3', 'us'].includes(m) ? m : known ? known.m : guess, n: known ? known.n : '' };
    }).filter((w) => w.s && !seen.has(w.s) && seen.add(w.s));
    state.cfg = { demo: $('cDemo').checked, brapiToken: $('cBrapi').value.trim(), twelveKey: $('cTd').value.trim(), poll: +$('cPoll').value || 60, notif: $('cNotif').checked, light: $('cLight').checked, watch: watch.length ? watch : D.DEFAULT_WATCHLIST };
    store.set('cfg', state.cfg);
    if (state.cfg.notif && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
    applyTheme(); $('cfg').close(); state.candles = {}; state.an = {}; state.err = {}; renderList(); start();
  }

  // ---------- eventos ----------
  $('mkts').onclick = (e) => { const m = e.target.dataset.m; if (!m) return; state.mkt = m; store.set('mkt', m); renderChips(); start(); };
  $('tfs').onclick = (e) => { const t = e.target.dataset.t; if (!t) return; state.tf = t; store.set('tf', t); renderChips(); renderList(); start(); };
  $('list').onclick = (e) => { const c = e.target.closest('.card'); if (c) openDetail(c.dataset.s); };
  $('back').onclick = () => history.back();
  window.addEventListener('popstate', closeDetail);
  window.addEventListener('resize', () => state.open && renderDetail());

  $('dTfs').onclick = (e) => { const t = e.target.dataset.t; if (!t || t === state.dtf) return; state.dtf = t; chart.reset(); renderDTfs(); lastBody = ''; ensureDetail(); renderDetail(); };
  $('dLayers').onclick = (e) => { const l = e.target.dataset.l; if (!l) return; state.layers[l] = !state.layers[l]; store.set('layers', state.layers); renderLayers(); renderDetail(); };
  $('lAll').onclick = () => { LAYERS.forEach(([k]) => (state.layers[k] = true)); store.set('layers', state.layers); renderLayers(); renderDetail(); };
  $('lNone').onclick = () => { LAYERS.forEach(([k]) => (state.layers[k] = false)); store.set('layers', state.layers); renderLayers(); renderDetail(); };
  $('zIn').onclick = () => chart.zoom(0.7); $('zOut').onclick = () => chart.zoom(1.4);
  $('zBack').onclick = () => chart.jump(1); $('zFwd').onclick = () => chart.jump(-1); $('zReset').onclick = () => chart.reset();

  $('btnCfg').onclick = openCfg; $('cCancel').onclick = () => $('cfg').close(); $('cSave').onclick = saveCfg;
  $('cAddBtn').onclick = () => { const v = $('cAdd').value; if (!v) return; $('cWl').value = $('cWl').value.trim() + `\n${v},crypto`; fillAdd(wlSyms()); };
  $('cReset').onclick = () => { $('cWl').value = D.DEFAULT_WATCHLIST.map((w) => `${w.s},${w.m}`).join('\n'); fillAdd(wlSyms()); };

  applyTheme(); renderChips(); renderList(); start();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});

  window.__radar = { state, chart }; // facilita testes
})();
