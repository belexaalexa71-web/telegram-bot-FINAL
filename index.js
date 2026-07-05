'use strict';

const fs = require('fs');
const path = require('path');
const { Telegraf, Markup } = require('telegraf');
const { Pool } = require('pg');

const BOT_TOKEN = process.env.BOT_TOKEN;
const OWNER_ID = String(process.env.OWNER_ID || '').trim();
const ADMIN_IDS = String(process.env.ADMIN_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
const DATABASE_URL = process.env.DATABASE_URL;
const GROUP_SILENT_MODE = String(process.env.GROUP_SILENT_MODE || 'true').toLowerCase() !== 'false';
const PRICE_REFRESH_MINUTES = Number(process.env.PRICE_REFRESH_MINUTES || 5);

const RPC_ENDPOINTS = {
  ethereum: process.env.ETHEREUM_RPC_URL || 'https://cloudflare-eth.com',
  bsc: process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org',
  base: process.env.BASE_RPC_URL || 'https://mainnet.base.org',
  polygon: process.env.POLYGON_RPC_URL || 'https://polygon-rpc.com',
  arbitrum: process.env.ARBITRUM_RPC_URL || 'https://arb1.arbitrum.io/rpc',
  optimism: process.env.OPTIMISM_RPC_URL || 'https://mainnet.optimism.io',
  avalanche: process.env.AVALANCHE_RPC_URL || 'https://api.avax.network/ext/bc/C/rpc',
  solana: process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
};

const EXPLORERS = {
  ethereum: 'https://etherscan.io/token/',
  bsc: 'https://bscscan.com/token/',
  base: 'https://basescan.org/token/',
  polygon: 'https://polygonscan.com/token/',
  arbitrum: 'https://arbiscan.io/token/',
  optimism: 'https://optimistic.etherscan.io/token/',
  avalanche: 'https://snowtrace.io/token/',
  solana: 'https://solscan.io/token/'
};

if (!BOT_TOKEN) {
  console.error('BOT_TOKEN is required. Add it in Railway Variables.');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
let botUsername = '';
const sessions = new Map();

const DEFAULTS = {
  project_name: 'TRINTOPE',
  status: 'Building',
  website_url: 'https://ea32b09e.trintope-universe.pages.dev/',
  x_url: 'https://x.com/AndrejK40133234',
  telegram_group_url: '',
  telegram_channel_url: '',
  contract: '',
  chain: '',
  buy_url: '',
  chart_url: '',
  pair_address: '',
  dex_id: '',
  token_name: '',
  token_symbol: '',
  auto_price: 'on',
  launch_mode: 'off',
  price_alerts: 'off',
  alert_up_percent: '10',
  alert_down_percent: '10',
  last_alert_price_usd: '',
  last_alert_at: '',
  launch_announced: 'off',
  admin_log: '',
  last_security_check: '',
  last_blockchain_check: '',
  last_blockchain_check_at: '',
  explorer_url: '',
  token_supply: '',
  token_decimals: '',
  holders_count: '',
  top_holders: '',
  chain_verified: '',
  last_price_usd: '',
  last_price_change_5m: '',
  last_price_change_1h: '',
  last_price_change_6h: '',
  last_price_change_24h: '',
  last_liquidity_usd: '',
  last_volume_24h: '',
  last_market_cap: '',
  last_fdv: '',
  last_price_updated_at: '',
  news: 'No announcements yet. Follow our official links for updates.',
  roadmap: '✅ Website\n✅ Telegram Bot\n✅ X\n🔄 Community\n⬜ Token Launch\n⬜ DEX Listing\n⬜ Marketing\n⬜ CEX Listing',
  tokenomics: 'Coming soon. Tokenomics will be published before launch.',
  faq: 'What is TRINTOPE?\nTRINTOPE is a community-driven Web3 project.\n\nWhen launch?\nThe official launch date will be announced soon.\n\nWhere can I buy?\nThe buy link will be available after launch.',
  support: 'Need help? Contact us through the official X account.'
};

class Store {
  constructor() {
    this.pool = null;
    this.file = path.join(__dirname, 'bot-data.json');
    this.memory = { settings: { ...DEFAULTS }, users: {} };
  }

  async init() {
    if (DATABASE_URL) {
      try {
        this.pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
        await this.pool.query('select 1');
        await this.pool.query('create table if not exists settings (key text primary key, value text not null)');
        await this.pool.query('create table if not exists users (id text primary key, username text, first_name text, updated_at timestamptz default now())');
        for (const [key, value] of Object.entries(DEFAULTS)) {
          await this.pool.query('insert into settings(key,value) values($1,$2) on conflict (key) do nothing', [key, value]);
        }
        console.log('Database connected.');
        return;
      } catch (err) {
        console.warn('Database unavailable, falling back to local file:', err.message);
        this.pool = null;
      }
    }
    this.loadFile();
  }

  loadFile() {
    try {
      if (fs.existsSync(this.file)) {
        const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        this.memory.settings = { ...DEFAULTS, ...(data.settings || {}) };
        this.memory.users = data.users || {};
      }
    } catch (err) {
      console.warn('Could not load local file store:', err.message);
    }
  }

  saveFile() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.memory, null, 2)); } catch (_) {}
  }

  async getSettings() {
    if (this.pool) {
      const res = await this.pool.query('select key,value from settings');
      const out = { ...DEFAULTS };
      for (const row of res.rows) out[row.key] = row.value;
      return out;
    }
    return { ...DEFAULTS, ...this.memory.settings };
  }

  async get(key) {
    const s = await this.getSettings();
    return s[key] || '';
  }

  async set(key, value) {
    value = String(value ?? '');
    if (this.pool) {
      await this.pool.query('insert into settings(key,value) values($1,$2) on conflict (key) do update set value=excluded.value', [key, value]);
    } else {
      this.memory.settings[key] = value;
      this.saveFile();
    }
  }

  async setMany(values) {
    for (const [key, value] of Object.entries(values)) await this.set(key, value);
  }

  async addUser(user) {
    if (!user || !user.id) return;
    const id = String(user.id);
    if (this.pool) {
      await this.pool.query(
        'insert into users(id,username,first_name,updated_at) values($1,$2,$3,now()) on conflict (id) do update set username=excluded.username, first_name=excluded.first_name, updated_at=now()',
        [id, user.username || '', user.first_name || '']
      );
    } else {
      this.memory.users[id] = { username: user.username || '', first_name: user.first_name || '', updated_at: new Date().toISOString() };
      this.saveFile();
    }
  }

  async users() {
    if (this.pool) {
      const res = await this.pool.query('select id from users');
      return res.rows.map(r => r.id);
    }
    return Object.keys(this.memory.users);
  }

  async userCount() {
    if (this.pool) {
      const res = await this.pool.query('select count(*)::int as count from users');
      return res.rows[0].count;
    }
    return Object.keys(this.memory.users).length;
  }
}

const store = new Store();

function isOwner(ctx) {
  const id = String(ctx.from?.id || '');
  return id && (id === OWNER_ID || ADMIN_IDS.includes(id));
}

function esc(text) {
  return String(text || '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
}

function shortContract(c) {
  if (!c) return '';
  return c.length > 18 ? `${c.slice(0, 8)}...${c.slice(-6)}` : c;
}

function openBotUrl() {
  return botUsername ? `https://t.me/${botUsername}` : 'https://t.me/';
}

function chainFromDex(chainId) {
  return normalizeChain(chainId);
}

function getRpcUrl(chain) {
  const c = normalizeChain(chain);
  return RPC_ENDPOINTS[c] || '';
}

function explorerUrl(chain, contract) {
  const c = normalizeChain(chain);
  return contract && EXPLORERS[c] ? `${EXPLORERS[c]}${contract}` : '';
}

function functionSelector(name) {
  const selectors = {
    name: '0x06fdde03',
    symbol: '0x95d89b41',
    decimals: '0x313ce567',
    totalSupply: '0x18160ddd'
  };
  return selectors[name];
}

function strip0x(x) { return String(x || '').startsWith('0x') ? String(x).slice(2) : String(x || ''); }

function hexToNumber(hex) {
  const h = strip0x(hex);
  if (!h) return null;
  try { return Number(BigInt('0x' + h)); } catch (_) { return null; }
}

function decodeAbiString(hex) {
  const h = strip0x(hex);
  if (!h || /^0+$/.test(h)) return '';
  try {
    // Dynamic string: offset + length + bytes
    if (h.length >= 128) {
      const len = Number(BigInt('0x' + h.slice(64, 128)));
      const data = h.slice(128, 128 + len * 2);
      return Buffer.from(data, 'hex').toString('utf8').replace(/ /g, '').trim();
    }
    // bytes32 fallback
    return Buffer.from(h.slice(0, 64), 'hex').toString('utf8').replace(/ /g, '').trim();
  } catch (_) { return ''; }
}

async function jsonRpc(url, method, params = []) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params })
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || 'RPC error');
  return data.result;
}

async function evmCall(chain, contract, selector) {
  const rpc = getRpcUrl(chain);
  if (!rpc) throw new Error(`No RPC endpoint for ${chain}`);
  return jsonRpc(rpc, 'eth_call', [{ to: contract, data: selector }, 'latest']);
}

async function scanEvmToken(contract, chain) {
  const rpc = getRpcUrl(chain);
  if (!rpc) throw new Error(`No RPC endpoint for ${chain}`);
  const code = await jsonRpc(rpc, 'eth_getCode', [contract, 'latest']);
  const exists = code && code !== '0x';
  let name = '', symbol = '', decimals = '', supplyRaw = '', supply = '';
  if (exists) {
    name = decodeAbiString(await evmCall(chain, contract, functionSelector('name')).catch(() => ''));
    symbol = decodeAbiString(await evmCall(chain, contract, functionSelector('symbol')).catch(() => ''));
    const decN = hexToNumber(await evmCall(chain, contract, functionSelector('decimals')).catch(() => ''));
    decimals = Number.isFinite(decN) ? String(decN) : '';
    const totalRawHex = await evmCall(chain, contract, functionSelector('totalSupply')).catch(() => '');
    const totalRaw = totalRawHex ? BigInt('0x' + strip0x(totalRawHex)) : null;
    supplyRaw = totalRaw !== null ? totalRaw.toString() : '';
    if (totalRaw !== null && decimals !== '') {
      const d = BigInt(decimals || '0');
      const denom = 10n ** d;
      const whole = totalRaw / denom;
      const frac = totalRaw % denom;
      supply = Number(whole).toLocaleString('en-US');
      if (whole < 1_000_000_000_000n && d > 0n) {
        const fracStr = frac.toString().padStart(Number(d), '0').slice(0, 4).replace(/0+$/, '');
        if (fracStr) supply += '.' + fracStr;
      }
    }
  }
  return { exists, name, symbol, decimals, supply, supplyRaw, holdersCount: '', topHolders: '', explorer: explorerUrl(chain, contract) };
}

async function scanSolanaToken(contract) {
  const rpc = getRpcUrl('solana');
  const info = await jsonRpc(rpc, 'getAccountInfo', [contract, { encoding: 'jsonParsed' }]);
  const exists = !!info?.value;
  let supply = '', decimals = '', holdersCount = '', topHolders = '';
  if (exists) {
    const sup = await jsonRpc(rpc, 'getTokenSupply', [contract]).catch(() => null);
    supply = sup?.value?.uiAmountString || '';
    decimals = sup?.value?.decimals !== undefined ? String(sup.value.decimals) : '';
    const largest = await jsonRpc(rpc, 'getTokenLargestAccounts', [contract]).catch(() => null);
    const top = Array.isArray(largest?.value) ? largest.value.slice(0, 10).map((a, i) => `${i+1}. ${shortContract(a.address)} — ${a.uiAmountString || a.amount}`).join('\n') : '';
    topHolders = top;
    if (Array.isArray(largest?.value)) holdersCount = 'Top holders available';
  }
  return { exists, name: '', symbol: '', decimals, supply, supplyRaw: '', holdersCount, topHolders, explorer: explorerUrl('solana', contract) };
}

async function scanBlockchainToken(contract, chain = '') {
  const detected = detectContractType(contract, chain);
  const normalized = normalizeChain(chain) || detected.chain;
  let result;
  if (detected.type === 'evm') result = await scanEvmToken(contract, normalized === 'evm' ? 'ethereum' : normalized);
  else if (detected.type === 'solana') result = await scanSolanaToken(contract);
  else throw new Error('Unsupported or invalid contract format');
  const values = {
    chain_verified: result.exists ? 'yes' : 'no',
    token_name: result.name || (await store.get('token_name')),
    token_symbol: result.symbol || (await store.get('token_symbol')),
    token_decimals: result.decimals || '',
    token_supply: result.supply || '',
    holders_count: result.holdersCount || '',
    top_holders: result.topHolders || '',
    explorer_url: result.explorer || explorerUrl(normalized, contract),
    last_blockchain_check_at: new Date().toISOString()
  };
  const text = [
    '🔌 Blockchain API Check',
    '',
    `Contract exists: ${result.exists ? '🟢 Yes' : '🔴 No'}`,
    `Chain: ${normalized || '—'}`,
    `Name: ${values.token_name || '—'}`,
    `Symbol: ${values.token_symbol || '—'}`,
    `Decimals: ${values.token_decimals || '—'}`,
    `Supply: ${values.token_supply || '—'}`,
    `Explorer: ${values.explorer_url || '—'}`,
    values.top_holders ? `\nTop accounts:\n${values.top_holders}` : ''
  ].filter(Boolean).join('\n');
  values.last_blockchain_check = text;
  await store.setMany(values);
  return { ok: result.exists, text, values };
}

function normalizeChain(chain) {
  const c = String(chain || '').trim().toLowerCase();
  if (!c) return '';
  const map = {
    eth: 'ethereum', ethereum: 'ethereum', erc20: 'ethereum',
    bsc: 'bsc', bnb: 'bsc', 'bnb chain': 'bsc', binance: 'bsc',
    sol: 'solana', solana: 'solana',
    base: 'base',
    polygon: 'polygon', matic: 'polygon',
    arbitrum: 'arbitrum', arb: 'arbitrum',
    optimism: 'optimism', op: 'optimism',
    avalanche: 'avalanche', avax: 'avalanche',
    ton: 'ton'
  };
  return map[c] || c.replace(/\s+/g, '');
}

function formatUsd(value, max = 8) {
  if (value === undefined || value === null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (n === 0) return '$0';
  if (Math.abs(n) >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 6 })}`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: max })}`;
}

function formatNumber(value) {
  if (value === undefined || value === null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function formatPercent(value) {
  if (value === undefined || value === null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function bestPair(pairs) {
  if (!Array.isArray(pairs) || !pairs.length) return null;
  return pairs
    .filter(p => p && p.url && p.chainId)
    .sort((a, b) => Number(b?.liquidity?.usd || 0) - Number(a?.liquidity?.usd || 0))[0] || null;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'accept': 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

async function findTokenPair(contract, chain = '') {
  contract = String(contract || '').trim();
  if (!contract) return null;
  const normalizedChain = normalizeChain(chain);

  if (normalizedChain) {
    try {
      const data = await fetchJson(`https://api.dexscreener.com/token-pairs/v1/${encodeURIComponent(normalizedChain)}/${encodeURIComponent(contract)}`);
      const p = bestPair(Array.isArray(data) ? data : data.pairs);
      if (p) return p;
    } catch (err) {
      console.warn('DexScreener token-pairs lookup failed:', err.message);
    }
  }

  try {
    const data = await fetchJson(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(contract)}`);
    const pairs = Array.isArray(data?.pairs) ? data.pairs.filter(p => {
      const base = String(p?.baseToken?.address || '').toLowerCase();
      const quote = String(p?.quoteToken?.address || '').toLowerCase();
      const target = contract.toLowerCase();
      return base === target || quote === target || String(p?.pairAddress || '').toLowerCase() === target;
    }) : [];
    return bestPair(pairs.length ? pairs : data?.pairs);
  } catch (err) {
    console.warn('DexScreener search lookup failed:', err.message);
  }
  return null;
}

async function fetchPairBySettings(settings) {
  if (settings.pair_address && settings.chain) {
    try {
      const data = await fetchJson(`https://api.dexscreener.com/latest/dex/pairs/${encodeURIComponent(settings.chain)}/${encodeURIComponent(settings.pair_address)}`);
      const p = bestPair(data?.pairs);
      if (p) return p;
    } catch (err) {
      console.warn('DexScreener pair lookup failed:', err.message);
    }
  }
  if (settings.contract) return findTokenPair(settings.contract, settings.chain);
  return null;
}

function pairToSettings(pair, contract = '') {
  const base = pair?.baseToken || {};
  return {
    contract: contract || base.address || '',
    chain: pair?.chainId || '',
    pair_address: pair?.pairAddress || '',
    dex_id: pair?.dexId || '',
    token_name: base.name || '',
    token_symbol: base.symbol || '',
    chart_url: pair?.url || '',
    buy_url: pair?.url || '',
    last_price_usd: pair?.priceUsd || '',
    last_price_change_5m: pair?.priceChange?.m5 ?? '',
    last_price_change_1h: pair?.priceChange?.h1 ?? '',
    last_price_change_6h: pair?.priceChange?.h6 ?? '',
    last_price_change_24h: pair?.priceChange?.h24 ?? '',
    last_liquidity_usd: pair?.liquidity?.usd ?? '',
    last_volume_24h: pair?.volume?.h24 ?? '',
    last_market_cap: pair?.marketCap ?? '',
    last_fdv: pair?.fdv ?? '',
    explorer_url: explorerUrl(pair?.chainId || '', contract || base.address || ''),
    last_price_updated_at: new Date().toISOString()
  };
}

async function refreshPriceData() {
  const s = await store.getSettings();
  if (!s.contract || s.auto_price === 'off') return { ok: false, reason: 'Auto price disabled or contract is empty.' };
  const previousPrice = s.last_price_usd;
  const pair = await fetchPairBySettings(s);
  if (!pair) return { ok: false, reason: 'Pair not found yet. Token may not be live or liquidity is not added.' };
  const values = pairToSettings(pair, s.contract);
  await store.setMany(values);
  const lastBc = s.last_blockchain_check_at ? new Date(s.last_blockchain_check_at).getTime() : 0;
  if (Date.now() - lastBc > 30 * 60 * 1000) {
    await scanBlockchainToken(s.contract, values.chain || s.chain).catch(err => console.warn('Scheduled blockchain scan failed:', err.message));
  }
  return { ok: true, pair, values, previousPrice };
}

async function autoSetupContract(contract, chain = '') {
  contract = String(contract || '').trim();
  if (!contract) return { ok: false, reason: 'Contract is empty.' };
  const pair = await findTokenPair(contract, chain);
  if (!pair) {
    await store.setMany({ contract, chain: normalizeChain(chain), auto_price: 'on' });
    return { ok: false, reason: 'Contract saved, but pair was not found yet. Add liquidity/trading, then press Refresh Price.' };
  }
  const values = pairToSettings(pair, contract);
  values.auto_price = 'on';
  values.explorer_url = explorerUrl(values.chain, contract);
  await store.setMany(values);
  await scanBlockchainToken(contract, values.chain).catch(err => console.warn('Blockchain scan after auto setup failed:', err.message));
  if (String(DEFAULTS.status).toLowerCase() === String((await store.get('status')) || '').toLowerCase()) await store.set('status', 'LIVE');
  return { ok: true, pair, values };
}

function marketTextFromSettings(s) {
  const title = s.token_symbol ? `${s.token_name || 'Token'} (${s.token_symbol})` : 'Token';
  return `💰 Price\n\n${title}\nChain: ${s.chain || '—'}\nDEX: ${s.dex_id || '—'}\n\nPrice: ${formatUsd(s.last_price_usd)}\n24h: ${formatPercent(s.last_price_change_24h)}\nLiquidity: ${formatUsd(s.last_liquidity_usd, 2)}\nVolume 24h: ${formatUsd(s.last_volume_24h, 2)}\nMarket Cap: ${formatUsd(s.last_market_cap || s.last_fdv, 2)}
Supply: ${s.token_supply || '—'}\n\nUpdated: ${s.last_price_updated_at ? new Date(s.last_price_updated_at).toLocaleString('en-GB') : '—'}\n\nContract: ${shortContract(s.contract)}
Explorer: ${s.explorer_url || '—'}`;
}

async function safeDelete(ctx, chatId, messageId) {
  try { await ctx.telegram.deleteMessage(chatId, messageId); } catch (_) {}
}

async function deleteLater(ctx, chatId, messageId, ms = 8000) {
  setTimeout(() => safeDelete(ctx, chatId, messageId), ms).unref?.();
}

async function mainKeyboard(ctx) {
  const s = await store.getSettings();
  const rows = [
    [Markup.button.callback('💰 Price', 'price'), Markup.button.callback('📈 Chart', 'chart')],
    [Markup.button.callback('🛒 Buy', 'buy'), Markup.button.url('🌐 Website', s.website_url || DEFAULTS.website_url)],
    [Markup.button.url('🐦 X', s.x_url || DEFAULTS.x_url), Markup.button.callback('📢 News', 'news')],
    [Markup.button.callback('💎 Tokenomics', 'tokenomics'), Markup.button.callback('🗺 Roadmap', 'roadmap')],
    [Markup.button.callback('👥 Community', 'community'), Markup.button.callback('📜 Contract', 'contract')],
    [Markup.button.callback('❓ FAQ', 'faq'), Markup.button.callback('📞 Support', 'support')],
    [Markup.button.callback('🔗 Official Links', 'links')]
  ];
  if (isOwner(ctx)) rows.push([Markup.button.callback('👑 Admin Panel', 'admin')]);
  return Markup.inlineKeyboard(rows);
}

async function homeText() {
  const s = await store.getSettings();
  const symbol = s.token_symbol ? `\n🪙 Token: ${esc(s.token_symbol)}` : '';
  const price = s.last_price_usd ? `\n💰 Price: ${formatUsd(s.last_price_usd)}` : '';
  return `🚀 Welcome to ${esc(s.project_name)}\n\nOfficial Project Bot\n\n🟢 Status: ${esc(s.status)}${symbol}${price}\n\nChoose an option below 👇`;
}

async function sendHome(ctx, edit = false) {
  const text = await homeText();
  const keyboard = await mainKeyboard(ctx);
  if (edit && ctx.callbackQuery?.message) {
    try { return await ctx.editMessageText(text, { parse_mode: 'HTML', ...keyboard }); } catch (_) {}
  }
  return ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
}

async function sectionText(key) {
  const s = await store.getSettings();
  if (key === 'price') {
    if (s.contract && s.auto_price !== 'off') {
      await refreshPriceData().catch(() => null);
      return marketTextFromSettings(await store.getSettings());
    }
    if (!s.contract) return '💰 Price\n\nToken is not live yet.\n\nPrice tracking will become available after launch.';
    return marketTextFromSettings(s);
  }
  if (key === 'chart') {
    if (s.chart_url) return `📈 Chart\n\nOpen chart:\n${s.chart_url}`;
    if (s.contract) return `📈 Chart\n\nChart will be available after launch.\n\nContract: ${s.contract}`;
    return '📈 Chart\n\nChart will be available after launch.';
  }
  if (key === 'buy') {
    if (s.buy_url) return `🛒 Buy\n\nOfficial buy link:\n${s.buy_url}`;
    return '🛒 Buy\n\nTrading is not available yet.\n\nStay tuned for the official launch.';
  }
  if (key === 'news') return `📢 News\n\n${s.news}`;
  if (key === 'tokenomics') return `💎 Tokenomics\n\n${s.tokenomics}`;
  if (key === 'roadmap') return `🗺 Roadmap\n\n${s.roadmap}`;
  if (key === 'faq') return `❓ FAQ\n\n${s.faq}`;
  if (key === 'support') return `📞 Support\n\n${s.support}`;
  if (key === 'contract') return s.contract ? `📜 Contract\n\nToken: ${s.token_name || '—'} ${s.token_symbol ? '(' + s.token_symbol + ')' : ''}\nChain: ${s.chain || 'Not set'}\nPair: ${s.pair_address || 'Not found yet'}\nContract:\n${s.contract}\nExplorer: ${s.explorer_url || '—'}` : '📜 Contract\n\nContract is not published yet.';
  if (key === 'community') {
    const lines = ['👥 Community\n'];
    lines.push(`🌐 Website: ${s.website_url || 'Not set'}`);
    lines.push(`🐦 X: ${s.x_url || 'Not set'}`);
    if (s.telegram_group_url) lines.push(`💬 Telegram Group: ${s.telegram_group_url}`);
    if (s.telegram_channel_url) lines.push(`📢 Telegram Channel: ${s.telegram_channel_url}`);
    return lines.join('\n');
  }
  if (key === 'links') {
    const lines = ['🔗 Official Links\n', 'Always use only official links.\n'];
    if (s.website_url) lines.push(`🌐 Website: ${s.website_url}`);
    if (s.x_url) lines.push(`🐦 X: ${s.x_url}`);
    if (s.telegram_group_url) lines.push(`💬 Telegram Group: ${s.telegram_group_url}`);
    if (s.telegram_channel_url) lines.push(`📢 Telegram Channel: ${s.telegram_channel_url}`);
    if (s.chart_url) lines.push(`📈 Chart: ${s.chart_url}`);
    if (s.buy_url) lines.push(`🛒 Buy: ${s.buy_url}`);
    if (s.contract) lines.push(`📜 Contract: ${s.contract}`);
    if (s.explorer_url) lines.push(`🔎 Explorer: ${s.explorer_url}`);
    return lines.join('\n');
  }
  return 'Unknown section.';
}

function backKeyboard() {
  return Markup.inlineKeyboard([[Markup.button.callback('⬅️ Back to menu', 'home')]]);
}

async function showSection(ctx, key) {
  const text = await sectionText(key);
  try {
    await ctx.editMessageText(text, { ...backKeyboard(), disable_web_page_preview: true });
  } catch (_) {
    await ctx.reply(text, { ...backKeyboard(), disable_web_page_preview: true });
  }
}

function adminKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🚀 Launch Mode', 'admin_launch_mode')],
    [Markup.button.callback('🛡 Security Check', 'admin_security_check'), Markup.button.callback('👥 Holders', 'admin_holders')],
    [Markup.button.callback('🔌 Blockchain API Check', 'admin_blockchain_check')],
    [Markup.button.callback('🚀 Auto Contract Setup', 'admin_auto_contract')],
    [Markup.button.callback('🔄 Refresh Price', 'admin_refresh_price'), Markup.button.callback('🤖 Auto Price ON/OFF', 'admin_toggle_auto_price')],
    [Markup.button.callback('🔔 Price Alerts ON/OFF', 'admin_toggle_price_alerts')],
    [Markup.button.callback('📈 Alert Up %', 'admin_set_alert_up'), Markup.button.callback('📉 Alert Down %', 'admin_set_alert_down')],
    [Markup.button.callback('🟢 Status', 'admin_set_status'), Markup.button.callback('📜 Contract', 'admin_set_contract')],
    [Markup.button.callback('⛓ Chain', 'admin_set_chain'), Markup.button.callback('🛒 Buy Link', 'admin_set_buy')],
    [Markup.button.callback('📈 Chart Link', 'admin_set_chart'), Markup.button.callback('🌐 Website', 'admin_set_website')],
    [Markup.button.callback('🐦 X', 'admin_set_x'), Markup.button.callback('📢 News', 'admin_set_news')],
    [Markup.button.callback('🗺 Roadmap', 'admin_set_roadmap'), Markup.button.callback('💎 Tokenomics', 'admin_set_tokenomics')],
    [Markup.button.callback('❓ FAQ', 'admin_set_faq'), Markup.button.callback('📨 Broadcast', 'admin_broadcast')],
    [Markup.button.callback('📊 Stats', 'admin_stats'), Markup.button.callback('⚙️ Show Settings', 'admin_settings')],
    [Markup.button.callback('⬅️ User Menu', 'home')]
  ]);
}

async function sendAdmin(ctx, edit = false) {
  if (!isOwner(ctx)) return ctx.reply('Access denied.');
  const text = '👑 TRINTOPE Admin Panel\n\nManage the bot directly from Telegram.\n\nUse Auto Contract Setup when your token is launched. Then press Launch Mode to switch status to LIVE, enable auto price and turn on price alerts.';
  if (edit && ctx.callbackQuery?.message) {
    try { return await ctx.editMessageText(text, adminKeyboard()); } catch (_) {}
  }
  return ctx.reply(text, adminKeyboard());
}

const fieldMap = {
  admin_auto_contract: ['auto_contract', 'Send token contract address. Optional: send chain and contract together. Examples:\nsolana EPjF...\nbsc 0x123...'],
  admin_set_status: ['status', 'Send new project status. Example: LIVE'],
  admin_set_contract: ['contract', 'Send token contract address. Bot will try to auto-detect market data.'],
  admin_set_chain: ['chain', 'Send blockchain/network. Example: Solana / BSC / Base / ETH'],
  admin_set_buy: ['buy_url', 'Send official buy link.'],
  admin_set_chart: ['chart_url', 'Send chart link.'],
  admin_set_website: ['website_url', 'Send website URL.'],
  admin_set_x: ['x_url', 'Send X/Twitter URL.'],
  admin_set_news: ['news', 'Send latest news text.'],
  admin_set_roadmap: ['roadmap', 'Send new roadmap text.'],
  admin_set_tokenomics: ['tokenomics', 'Send tokenomics text.'],
  admin_set_faq: ['faq', 'Send FAQ text.'],
  admin_set_alert_up: ['alert_up_percent', 'Send UP alert threshold percent. Example: 10'],
  admin_set_alert_down: ['alert_down_percent', 'Send DOWN alert threshold percent. Example: 10'],
  admin_broadcast: ['broadcast', 'Send message to broadcast to all bot users.']
};

async function askAdminField(ctx, action) {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  const [field, prompt] = fieldMap[action];
  sessions.set(String(ctx.from.id), { field });
  await ctx.answerCbQuery();
  await ctx.reply(`✍️ ${prompt}\n\nSend /cancel to cancel.`);
}

function splitChainAndContract(text) {
  const parts = String(text || '').trim().split(/\s+/);
  if (parts.length >= 2 && !parts[0].startsWith('0x') && parts[0].length < 20) {
    return { chain: parts[0], contract: parts.slice(1).join('').trim() };
  }
  return { chain: '', contract: String(text || '').trim() };
}

async function handleAdminInput(ctx, text) {
  const id = String(ctx.from.id);
  const session = sessions.get(id);
  if (!session) return false;
  if (text === '/cancel') {
    sessions.delete(id);
    await ctx.reply('Cancelled.');
    return true;
  }
  if (session.field === 'broadcast') {
    sessions.delete(id);
    const ids = await store.users();
    let ok = 0, fail = 0;
    for (const uid of ids) {
      try { await ctx.telegram.sendMessage(uid, `📢 TRINTOPE Announcement\n\n${text}`); ok++; } catch (_) { fail++; }
    }
    await ctx.reply(`Broadcast finished.\nSent: ${ok}\nFailed: ${fail}`);
    return true;
  }
  if (session.field === 'auto_contract' || session.field === 'contract') {
    sessions.delete(id);
    const { chain, contract } = splitChainAndContract(text);
    const result = await autoSetupContract(contract, chain || await store.get('chain'));
    if (result.ok) {
      const s = await store.getSettings();
      await ctx.reply(`✅ Contract setup complete.\n\nToken: ${s.token_name || '—'} ${s.token_symbol ? '(' + s.token_symbol + ')' : ''}\nChain: ${s.chain}\nDEX: ${s.dex_id || '—'}\nPrice: ${formatUsd(s.last_price_usd)}\nChart/Buy link saved.`, adminKeyboard());
    } else {
      await ctx.reply(`⚠️ ${result.reason}\n\nContract saved. Try Refresh Price after liquidity/trading is live.`, adminKeyboard());
    }
    return true;
  }
  await store.set(session.field, text);
  sessions.delete(id);
  await ctx.reply(`✅ Saved: ${session.field}\n\n${text}`, adminKeyboard());
  return true;
}

async function quickSet(ctx, field, value) {
  if (!isOwner(ctx)) return ctx.reply('Access denied.');
  if (!value) return ctx.reply(`Usage: /set${field} value`);
  if (field === 'contract') {
    const result = await autoSetupContract(value, await store.get('chain'));
    return ctx.reply(result.ok ? '✅ Contract saved and market data detected.' : `⚠️ ${result.reason}`);
  }
  await store.set(field, value);
  return ctx.reply(`✅ Saved ${field}:\n${value}`);
}

async function handleGroupCommand(ctx) {
  const chatId = ctx.chat.id;
  const messageId = ctx.message.message_id;
  if (GROUP_SILENT_MODE) await safeDelete(ctx, chatId, messageId);
  try {
    await store.addUser(ctx.from);
    await ctx.telegram.sendMessage(ctx.from.id, await homeText(), { parse_mode: 'HTML', ...(await mainKeyboard(ctx)) });
  } catch (_) {
    const msg = await ctx.reply('Open the TRINTOPE bot in private chat 👇', Markup.inlineKeyboard([
      [Markup.button.url('🚀 Open TRINTOPE Bot', openBotUrl())]
    ]));
    await deleteLater(ctx, chatId, msg.message_id, 8000);
  }
}

bot.use(async (ctx, next) => {
  try {
    if (ctx.from) await store.addUser(ctx.from);
  } catch (_) {}
  return next();
});

bot.start(async (ctx) => {
  if (ctx.chat.type !== 'private') return handleGroupCommand(ctx);
  await sendHome(ctx);
});

bot.command('myid', async (ctx) => {
  if (ctx.chat.type !== 'private') return handleGroupCommand(ctx);
  await ctx.reply(`Your Telegram ID:\n${ctx.from.id}`);
});

bot.command('admin', async (ctx) => {
  if (ctx.chat.type !== 'private') return handleGroupCommand(ctx);
  await sendAdmin(ctx);
});

bot.command('settings', async (ctx) => {
  if (!isOwner(ctx)) return ctx.reply('Access denied.');
  const s = await store.getSettings();
  await ctx.reply(Object.entries(s).map(([k,v]) => `${k}: ${v || '-'}`).join('\n').slice(0, 3900));
});

bot.command('refreshprice', async (ctx) => {
  if (!isOwner(ctx)) return ctx.reply('Access denied.');
  const result = await refreshPriceData();
  if (!result.ok) return ctx.reply(`⚠️ ${result.reason}`);
  await maybeSendPriceAlert(result);
  await ctx.reply(`✅ Price refreshed.\n\n${marketTextFromSettings(await store.getSettings())}`);
});

bot.command('blockchaincheck', async (ctx) => {
  if (!isOwner(ctx)) return ctx.reply('Access denied.');
  const s = await store.getSettings();
  if (!s.contract) return ctx.reply('Contract is not set yet.');
  const result = await scanBlockchainToken(s.contract, s.chain).catch(err => ({ ok: false, text: `🔴 Blockchain check failed: ${err.message}` }));
  await ctx.reply(result.text, { disable_web_page_preview: true });
});

bot.command('autocontract', async (ctx) => {
  if (!isOwner(ctx)) return ctx.reply('Access denied.');
  const raw = ctx.message.text.replace('/autocontract', '').trim();
  if (!raw) return ctx.reply('Usage: /autocontract <contract>\nOptional: /autocontract solana <contract>');
  const { chain, contract } = splitChainAndContract(raw);
  const result = await autoSetupContract(contract, chain || await store.get('chain'));
  await ctx.reply(result.ok ? `✅ Auto setup complete.\n\n${marketTextFromSettings(await store.getSettings())}` : `⚠️ ${result.reason}`);
});

bot.command('setcontract', async ctx => quickSet(ctx, 'contract', ctx.message.text.replace('/setcontract', '').trim()));
bot.command('setchain', async ctx => quickSet(ctx, 'chain', ctx.message.text.replace('/setchain', '').trim()));
bot.command('setbuy', async ctx => quickSet(ctx, 'buy_url', ctx.message.text.replace('/setbuy', '').trim()));
bot.command('setchart', async ctx => quickSet(ctx, 'chart_url', ctx.message.text.replace('/setchart', '').trim()));
bot.command('setwebsite', async ctx => quickSet(ctx, 'website_url', ctx.message.text.replace('/setwebsite', '').trim()));
bot.command('setx', async ctx => quickSet(ctx, 'x_url', ctx.message.text.replace('/setx', '').trim()));
bot.command('setstatus', async ctx => quickSet(ctx, 'status', ctx.message.text.replace('/setstatus', '').trim()));
bot.command('setnews', async ctx => quickSet(ctx, 'news', ctx.message.text.replace('/setnews', '').trim()));

bot.command(['price','chart','buy','links','help'], async (ctx) => {
  if (ctx.chat.type !== 'private') return handleGroupCommand(ctx);
  const cmd = ctx.message.text.split(/\s+/)[0].replace('/','').split('@')[0];
  if (cmd === 'help') return showSection(ctx, 'support');
  return showSection(ctx, cmd === 'links' ? 'links' : cmd);
});

bot.on('text', async (ctx, next) => {
  if (ctx.chat.type !== 'private') return next();
  const text = ctx.message.text.trim();
  if (await handleAdminInput(ctx, text)) return;
  return next();
});

bot.on('message', async (ctx, next) => {
  if (ctx.chat?.type !== 'private' && ctx.message?.text?.startsWith('/')) {
    return handleGroupCommand(ctx);
  }
  return next();
});

bot.action('home', async ctx => { await ctx.answerCbQuery(); await sendHome(ctx, true); });
bot.action('admin', async ctx => { await ctx.answerCbQuery(); await sendAdmin(ctx, true); });

for (const key of ['price','chart','buy','news','tokenomics','roadmap','faq','support','contract','community','links']) {
  bot.action(key, async ctx => {
    if (ctx.chat?.type !== 'private') {
      await ctx.answerCbQuery('Open the bot in private chat.', { show_alert: false });
      try { await ctx.deleteMessage(); } catch (_) {}
      return;
    }
    await ctx.answerCbQuery();
    await showSection(ctx, key);
  });
}

for (const action of Object.keys(fieldMap)) {
  bot.action(action, ctx => askAdminField(ctx, action));
}

bot.action('admin_refresh_price', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  await ctx.answerCbQuery('Refreshing...');
  const result = await refreshPriceData();
  if (!result.ok) return ctx.reply(`⚠️ ${result.reason}`, adminKeyboard());
  await maybeSendPriceAlert(result);
  await ctx.reply(`✅ Price refreshed.\n\n${marketTextFromSettings(await store.getSettings())}`, adminKeyboard());
});

bot.action('admin_toggle_auto_price', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  const s = await store.getSettings();
  const next = s.auto_price === 'off' ? 'on' : 'off';
  await store.set('auto_price', next);
  await ctx.answerCbQuery(`Auto price: ${next}`);
  await ctx.reply(`🤖 Auto Price is now: ${next.toUpperCase()}`, adminKeyboard());
});


bot.action('admin_toggle_price_alerts', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  const s = await store.getSettings();
  const next = s.price_alerts === 'on' ? 'off' : 'on';
  await store.set('price_alerts', next);
  if (next === 'on' && s.last_price_usd) await store.set('last_alert_price_usd', s.last_price_usd);
  await ctx.answerCbQuery(`Price alerts: ${next}`);
  await ctx.reply(`🔔 Price Alerts are now: ${next.toUpperCase()}

Up threshold: ${s.alert_up_percent || 10}%
Down threshold: ${s.alert_down_percent || 10}%`, adminKeyboard());
});

bot.action('admin_launch_mode', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  await ctx.answerCbQuery('Launching...');
  const result = await activateLaunchMode();
  const s = await store.getSettings();
  await ctx.reply(`🚀 Launch Mode activated.

Status: ${s.status}
Auto Price: ${s.auto_price}
Price Alerts: ${s.price_alerts}
Contract: ${s.contract ? shortContract(s.contract) : 'not set'}
Price: ${formatUsd(s.last_price_usd)}

${result.ok ? 'Market data updated.' : 'Market data not found yet: ' + result.reason}`, adminKeyboard());
});


bot.action('admin_blockchain_check', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  await ctx.answerCbQuery('Checking blockchain API...');
  const s = await store.getSettings();
  if (!s.contract) return ctx.reply('Contract is not set yet.', adminKeyboard());
  const result = await scanBlockchainToken(s.contract, s.chain).catch(err => ({ ok: false, text: `🔴 Blockchain check failed: ${err.message}` }));
  await ctx.reply(result.text, { ...adminKeyboard(), disable_web_page_preview: true });
});

bot.action('admin_security_check', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  await ctx.answerCbQuery('Checking...');
  const result = await basicSecurityCheck();
  await ctx.reply(result.text, adminKeyboard());
});

bot.action('admin_holders', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  await ctx.answerCbQuery();
  await ctx.reply(await holdersInfo(), adminKeyboard());
});

bot.action('admin_stats', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  const count = await store.userCount();
  const s = await store.getSettings();
  await ctx.answerCbQuery();
  await ctx.reply(`📊 Bot Stats\n\nUsers who opened bot: ${count}\nOwner ID configured: ${OWNER_ID ? 'yes' : 'no'}\nDatabase: ${store.pool ? 'Postgres' : 'local fallback'}\nAuto price: ${s.auto_price}\nLast price: ${formatUsd(s.last_price_usd)}\nLast update: ${s.last_price_updated_at || '—'}`);
});

bot.action('admin_settings', async ctx => {
  if (!isOwner(ctx)) return ctx.answerCbQuery('Access denied');
  const s = await store.getSettings();
  await ctx.answerCbQuery();
  await ctx.reply(Object.entries(s).map(([k,v]) => `${k}: ${v || '-'}`).join('\n').slice(0, 3900));
});

bot.catch((err, ctx) => {
  console.error('Bot error:', err && err.stack ? err.stack : err);
});


async function addAdminLog(action, details = '') {
  try {
    const s = await store.getSettings();
    const line = `${new Date().toISOString()} | ${action}${details ? ' | ' + String(details).slice(0, 500) : ''}`;
    const prev = String(s.admin_log || '').split('\n').filter(Boolean).slice(-24);
    prev.push(line);
    await store.set('admin_log', prev.join('\n'));
  } catch (_) {}
}

async function maybeSendPriceAlert(result) {
  try {
    const s = await store.getSettings();
    if (s.price_alerts !== 'on') return;
    const price = Number(result?.values?.last_price_usd || s.last_price_usd || 0);
    if (!Number.isFinite(price) || price <= 0) return;
    const base = Number(s.last_alert_price_usd || result?.previousPrice || 0);
    if (!Number.isFinite(base) || base <= 0) {
      await store.set('last_alert_price_usd', String(price));
      return;
    }
    const change = ((price - base) / base) * 100;
    const up = Number(s.alert_up_percent || 10);
    const down = Number(s.alert_down_percent || 10);
    const lastAt = s.last_alert_at ? new Date(s.last_alert_at).getTime() : 0;
    const cooldownMs = 10 * 60 * 1000;
    if (Date.now() - lastAt < cooldownMs) return;
    const hitUp = Number.isFinite(up) && change >= up;
    const hitDown = Number.isFinite(down) && change <= -Math.abs(down);
    if (!hitUp && !hitDown) return;
    const msg = `${hitUp ? '📈 Price Alert' : '📉 Price Alert'}\n\n${s.token_symbol || 'TRINTOPE'} moved ${formatPercent(change)} since last alert.\n\nPrice: ${formatUsd(price)}\n24h: ${formatPercent(s.last_price_change_24h)}\nLiquidity: ${formatUsd(s.last_liquidity_usd, 2)}\nChart: ${s.chart_url || '—'}`;
    if (OWNER_ID) await bot.telegram.sendMessage(OWNER_ID, msg, { disable_web_page_preview: true }).catch(() => null);
    if (s.telegram_channel_url && String(s.telegram_channel_url).startsWith('@')) {
      await bot.telegram.sendMessage(s.telegram_channel_url, msg, { disable_web_page_preview: true }).catch(() => null);
    }
    await store.setMany({ last_alert_price_usd: String(price), last_alert_at: new Date().toISOString() });
  } catch (err) {
    console.warn('Price alert failed:', err.message);
  }
}

async function activateLaunchMode() {
  await store.setMany({ status: 'LIVE', launch_mode: 'on', auto_price: 'on', price_alerts: 'on' });
  const result = await refreshPriceData().catch(err => ({ ok: false, reason: err.message }));
  await addAdminLog('Launch Mode activated', result.ok ? 'market data updated' : result.reason);
  return result;
}

function detectContractType(contract, chain = '') {
  const c = String(contract || '').trim();
  const normalized = normalizeChain(chain);
  if (/^0x[a-fA-F0-9]{40}$/.test(c)) return { type: 'evm', chain: normalized || 'evm', valid: true };
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(c)) return { type: 'solana', chain: normalized || 'solana', valid: true };
  if (c.length > 20) return { type: 'unknown', chain: normalized || 'unknown', valid: true };
  return { type: 'unknown', chain: normalized || 'unknown', valid: false };
}

async function basicSecurityCheck() {
  const s = await store.getSettings();
  const lines = ['🛡 Basic Contract & Market Check', ''];
  if (!s.contract) {
    lines.push('🔴 Contract is not set.');
    lines.push('', 'Add contract first: Admin Panel → Auto Contract Setup.');
    return { text: lines.join('\n'), ok: false };
  }
  const detected = detectContractType(s.contract, s.chain);
  lines.push(`Contract format: ${detected.valid ? '🟢 Looks valid' : '🔴 Looks unusual'}`);
  lines.push(`Detected type: ${detected.type}`);
  lines.push(`Chain: ${s.chain || detected.chain || '—'}`);
  lines.push(`Contract: ${shortContract(s.contract)}`);
  const bc = await scanBlockchainToken(s.contract, s.chain).catch(err => ({ ok: false, text: `Blockchain RPC: 🔴 ${err.message}` }));
  lines.push('', bc.text);
  let pair = null;
  try { pair = await fetchPairBySettings(s); } catch (_) {}
  if (pair) {
    const values = pairToSettings(pair, s.contract);
    await store.setMany(values);
    const liq = Number(values.last_liquidity_usd || 0);
    const vol = Number(values.last_volume_24h || 0);
    lines.push('', 'Market data: 🟢 Found');
    lines.push(`DEX: ${values.dex_id || '—'}`);
    lines.push(`Pair: ${shortContract(values.pair_address || '') || '—'}`);
    lines.push(`Price: ${formatUsd(values.last_price_usd)}`);
    lines.push(`Liquidity: ${formatUsd(liq, 2)} ${liq < 1000 ? '⚠️ Low/early liquidity' : '🟢'}`);
    lines.push(`Volume 24h: ${formatUsd(vol, 2)}`);
    lines.push(`Chart: ${values.chart_url || '—'}`);
  } else {
    lines.push('', 'Market data: 🟡 Not found yet');
    lines.push('This is normal before liquidity/trading is live.');
  }
  lines.push('', 'Important: this is not a full smart-contract audit. It checks format and public DEX market data only.');
  const text = lines.join('\n');
  await store.set('last_security_check', text);
  await addAdminLog('Security check', pair ? 'pair found' : 'pair not found');
  return { text, ok: !!pair };
}

async function holdersInfo() {
  const s = await store.getSettings();
  const lines = ['👥 Holders', ''];
  if (!s.contract) {
    lines.push('Contract is not set yet.');
    return lines.join('\n');
  }
  lines.push(`Contract: ${shortContract(s.contract)}`);
  lines.push(`Chain: ${s.chain || '—'}`);
  lines.push('');
  const scan = await scanBlockchainToken(s.contract, s.chain).catch(() => null);
  const fresh = await store.getSettings();
  if (fresh.top_holders) {
    lines.push('Top holder accounts from Solana RPC:');
    lines.push(fresh.top_holders);
  } else if (fresh.token_supply) {
    lines.push(`Total supply from blockchain RPC: ${fresh.token_supply}`);
    lines.push('Exact holder count requires a chain explorer/API key on most EVM networks.');
  } else {
    lines.push('Holder data is not available yet for this chain/API.');
  }
  lines.push('');
  lines.push('Price/liquidity/volume are handled through DEXScreener.');
  return lines.join('\n');
}

function startPriceLoop() {
  const ms = Math.max(1, PRICE_REFRESH_MINUTES) * 60 * 1000;
  setInterval(async () => {
    try {
      const result = await refreshPriceData();
      if (result.ok) {
        await maybeSendPriceAlert(result);
        console.log('Auto price refreshed:', result.values.last_price_usd, result.values.token_symbol || '');
      }
    } catch (err) {
      console.warn('Auto price refresh failed:', err.message);
    }
  }, ms).unref?.();
}

(async () => {
  await store.init();
  const me = await bot.telegram.getMe();
  botUsername = me.username;
  await bot.launch({ dropPendingUpdates: true });
  startPriceLoop();
  console.log('TRINTOPE Bot v3.4.0-real-apis is running.');
  console.log('Bot username:', botUsername);
  console.log('Group silent mode:', GROUP_SILENT_MODE);
  console.log('Owner configured:', OWNER_ID ? 'yes' : 'no');
  console.log('Price refresh minutes:', PRICE_REFRESH_MINUTES);
})();

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
