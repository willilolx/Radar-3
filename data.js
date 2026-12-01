/* Camada de dados — Mercado Radar
 * Cripto: Binance (REST + WebSocket combinado, sem chave)
 * B3: brapi.dev (token opcional; alguns tickers funcionam sem)
 * EUA: Twelve Data (chave gratuita)
 * Demo: candles sintéticos para testar offline */
(function (root) {
  'use strict';

  const TF = {
    '5m':  { binance: '5m',  brapi: ['5d', '5m'],  td: '5min',  ms: 5 * 60e3 },
    '15m': { binance: '15m', brapi: ['5d', '15m'], td: '15min', ms: 15 * 60e3 },
    '1h':  { binance: '1h',  brapi: ['1mo', '1h'], td: '1h',    ms: 60 * 60e3 },
    '4h':  { binance: '4h',  brapi: ['3mo', '1h'], td: '4h',    ms: 4 * 60 * 60e3, agg: 4 },
    '1d':  { binance: '1d',  brapi: ['1y', '1d'],  td: '1day',  ms: 24 * 60 * 60e3 },
    '1w':  { binance: '1w',  brapi: ['5y', '1wk'], td: '1week', ms: 7 * 24 * 60 * 60e3 },
  };

  const C = (s, n) => ({ s, m: 'crypto', n });
  const DEFAULT_WATCHLIST = [
    // Cripto — USDT
    C('BTCUSDT', 'Bitcoin'), C('ETHUSDT', 'Ethereum'), C('BNBUSDT', 'BNB'), C('SOLUSDT', 'Solana'),
    C('XRPUSDT', 'XRP'), C('ADAUSDT', 'Cardano'), C('DOGEUSDT', 'Dogecoin'), C('AVAXUSDT', 'Avalanche'),
    C('LINKUSDT', 'Chainlink'), C('DOTUSDT', 'Polkadot'), C('TRXUSDT', 'TRON'), C('LTCUSDT', 'Litecoin'),
    C('TONUSDT', 'Toncoin'), C('SUIUSDT', 'Sui'), C('NEARUSDT', 'NEAR'), C('APTUSDT', 'Aptos'),
    C('ARBUSDT', 'Arbitrum'), C('OPUSDT', 'Optimism'), C('INJUSDT', 'Injective'), C('ATOMUSDT', 'Cosmos'),
    C('UNIUSDT', 'Uniswap'), C('AAVEUSDT', 'Aave'), C('SHIBUSDT', 'Shiba Inu'), C('PEPEUSDT', 'Pepe'),
    // Cripto — BRL
    C('BTCBRL', 'Bitcoin / Real'), C('ETHBRL', 'Ethereum / Real'), C('SOLBRL', 'Solana / Real'), C('XRPBRL', 'XRP / Real'),
    // B3
    { s: 'PETR4', m: 'b3', n: 'Petrobras PN' },
    { s: 'VALE3', m: 'b3', n: 'Vale ON' },
    { s: 'ITUB4', m: 'b3', n: 'Itaú Unibanco PN' },
    { s: 'MGLU3', m: 'b3', n: 'Magazine Luiza' },
    // EUA
    { s: 'AAPL', m: 'us', n: 'Apple' },
    { s: 'NVDA', m: 'us', n: 'NVIDIA' },
    { s: 'MSFT', m: 'us', n: 'Microsoft' },
    { s: 'TSLA', m: 'us', n: 'Tesla' },
  ];

  // Pares extras sugeridos nas configurações (qualquer par da Binance também funciona se digitado)
  const EXTRA_CRYPTO = [
    ['FILUSDT', 'Filecoin'], ['ETCUSDT', 'Ethereum Classic'], ['BCHUSDT', 'Bitcoin Cash'], ['HBARUSDT', 'Hedera'],
    ['POLUSDT', 'Polygon'], ['ICPUSDT', 'Internet Computer'], ['RENDERUSDT', 'Render'], ['FETUSDT', 'Fetch.ai'],
    ['STXUSDT', 'Stacks'], ['IMXUSDT', 'Immutable'], ['SEIUSDT', 'Sei'], ['TIAUSDT', 'Celestia'],
    ['WIFUSDT', 'dogwifhat'], ['BONKUSDT', 'Bonk'], ['FLOKIUSDT', 'Floki'], ['ALGOUSDT', 'Algorand'],
    ['XLMUSDT', 'Stellar'], ['VETUSDT', 'VeChain'], ['MKRUSDT', 'Maker'], ['LDOUSDT', 'Lido DAO'],
    ['RUNEUSDT', 'THORChain'], ['GRTUSDT', 'The Graph'], ['SANDUSDT', 'The Sandbox'], ['MANAUSDT', 'Decentraland'],
    ['BNBBRL', 'BNB / Real'], ['DOGEBRL', 'Dogecoin / Real'], ['ADABRL', 'Cardano / Real'], ['USDTBRL', 'Tether / Real'],
    ['ETHBTC', 'ETH / BTC'], ['SOLBTC', 'SOL / BTC'],
  ].map(([s, n]) => C(s, n));

  async function getJSON(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  async function binanceCandles(symbol, tf, limit = 300) {
    const hosts = ['https://data-api.binance.vision', 'https://api.binance.com'];
    let lastErr;
    for (const h of hosts) {
      try {
        const d = await getJSON(`${h}/api/v3/klines?symbol=${symbol}&interval=${TF[tf].binance}&limit=${limit}`);
        return d.map((k) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
      } catch (e) { lastErr = e; }
    }
    throw new Error(lastErr && /400/.test(lastErr.message) ? 'par inexistente na Binance' : (lastErr ? lastErr.message : 'erro'));
  }

  function aggregate(cs, n) {
    const out = [], start = cs.length % n; // descarta o excedente mais antigo para fechar grupos completos
    for (let i = start; i + n <= cs.length; i += n) {
      const g = cs.slice(i, i + n);
      out.push({ t: g[0].t, o: g[0].o, h: Math.max(...g.map((x) => x.h)), l: Math.min(...g.map((x) => x.l)), c: g[n - 1].c, v: g.reduce((a, x) => a + x.v, 0) });
    }
    return out;
  }

  async function brapiCandles(symbol, tf, token) {
    const [range, interval] = TF[tf].brapi;
    const q = `range=${range}&interval=${interval}` + (token ? `&token=${encodeURIComponent(token)}` : '');
    const d = await getJSON(`https://brapi.dev/api/quote/${encodeURIComponent(symbol)}?${q}`);
    const hist = d.results && d.results[0] && d.results[0].historicalDataPrice;
    if (!hist || !hist.length) throw new Error('brapi sem histórico');
    let cs = hist
      .filter((x) => x.open != null && x.close != null)
      .map((x) => ({ t: x.date * 1000, o: x.open, h: x.high, l: x.low, c: x.close, v: x.volume || 0 }));
    if (TF[tf].agg) cs = aggregate(cs, TF[tf].agg); // brapi não entrega 4h: agrupa candles de 1h
    return cs;
  }

  async function twelveCandles(symbol, tf, key) {
    if (!key) throw new Error('Chave Twelve Data não configurada');
    const d = await getJSON(`https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=${TF[tf].td}&outputsize=300&order=ASC&apikey=${encodeURIComponent(key)}`);
    if (d.status === 'error') throw new Error(d.message || 'Twelve Data erro');
    return d.values.map((x) => ({ t: Date.parse(x.datetime.replace(' ', 'T') + 'Z'), o: +x.open, h: +x.high, l: +x.low, c: +x.close, v: +(x.volume || 0) }));
  }

  // ---------- Demo (sintético, determinístico por símbolo) ----------
  function rng(seed) {
    let s = 0;
    for (let i = 0; i < seed.length; i++) s = (s * 31 + seed.charCodeAt(i)) >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  const DEMO_BASE = { BTCUSDT: 90000, ETHUSDT: 3200, BNBUSDT: 650, SOLUSDT: 180, XRPUSDT: 2.3, ADAUSDT: 0.9, DOGEUSDT: 0.38,
    AVAXUSDT: 40, LINKUSDT: 22, DOTUSDT: 7, SHIBUSDT: 0.000025, PEPEUSDT: 0.000018, BTCBRL: 520000, ETHBRL: 18500,
    PETR4: 38, VALE3: 62, ITUB4: 34, MGLU3: 9, AAPL: 230, NVDA: 140, MSFT: 420, TSLA: 330 };
  function demoCandles(symbol, tf, n = 300) {
    const r = rng(symbol + tf);
    const base = DEMO_BASE[symbol] || 50 + (symbol.length * 37) % 200;
    const vol = base * (/USDT|BRL/.test(symbol) ? 0.012 : 0.008);
    const out = []; let p = base, drift = 0, now = Math.floor(Date.now() / TF[tf].ms) * TF[tf].ms;
    for (let i = 0; i < n; i++) {
      if (i % 40 === 0) drift = (r() - 0.45) * vol * 0.35;
      const o = p, c = Math.max(base * 0.01, o + drift + (r() - 0.5) * vol * 1.6);
      const h = Math.max(o, c) + r() * vol * 0.5, l = Math.max(base * 0.005, Math.min(o, c) - r() * vol * 0.5);
      out.push({ t: now - (n - 1 - i) * TF[tf].ms, o, h, l, c, v: 100 + r() * 900 });
      p = c;
    }
    return out;
  }

  async function getCandles(item, tf, cfg) {
    if (cfg.demo) return demoCandles(item.s, tf);
    if (item.m === 'crypto') return binanceCandles(item.s, tf);
    if (item.m === 'b3') {
      if (cfg.brapiToken || !cfg.twelveKey) return brapiCandles(item.s, tf, cfg.brapiToken);
      return twelveCandles(item.s + ':BOVESPA', tf, cfg.twelveKey);
    }
    return twelveCandles(item.s, tf, cfg.twelveKey);
  }

  // ---------- Tempo real ----------
  // Cripto: UM WebSocket combinado para todos os pares (evita limite de conexões da Binance).
  function subscribeCryptoMulti(symbols, tf, onCandle) {
    if (!symbols.length) return () => {};
    let ws, closed = false, retry = 0;
    const open = () => {
      const streams = symbols.map((s) => `${s.toLowerCase()}@kline_${TF[tf].binance}`).join('/');
      ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data), k = m.data && m.data.k;
        if (k) onCandle(k.s, { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v, closed: k.x });
      };
      ws.onopen = () => { retry = 0; };
      ws.onclose = () => { if (!closed) setTimeout(open, Math.min(15000, 1000 * ++retry)); };
      ws.onerror = () => ws.close();
    };
    open();
    return () => { closed = true; ws && ws.close(); };
  }

  function subscribePoll(fn, seconds) {
    const id = setInterval(fn, seconds * 1000);
    return () => clearInterval(id);
  }

  function subscribeDemo(onCandle, getLast) {
    const id = setInterval(() => {
      const l = getLast(); if (!l) return;
      const c = l.c * (1 + (Math.random() - 0.5) * 0.0015);
      onCandle({ ...l, c, h: Math.max(l.h, c), l: Math.min(l.l, c), v: l.v + Math.random() * 5 });
    }, 1500);
    return () => clearInterval(id);
  }

  root.MI_DATA = { TF, DEFAULT_WATCHLIST, EXTRA_CRYPTO, getCandles, subscribeCryptoMulti, subscribePoll, subscribeDemo, demoCandles, aggregate };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.MI_DATA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
