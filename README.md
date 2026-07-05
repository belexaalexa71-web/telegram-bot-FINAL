# TRINTOPE Bot v3.4.0 Real APIs

This version connects the bot to real market and blockchain data sources.

## Main features

- DEXScreener live market data: price, liquidity, volume, market cap, chart and buy link.
- Blockchain RPC checks for Solana and EVM tokens.
- Solana token supply and top token accounts through Solana RPC.
- EVM token existence, name, symbol, decimals and supply through JSON-RPC calls.
- Explorer links generated automatically.
- Admin button: Blockchain API Check.
- Admin command: /blockchaincheck.
- Auto Contract Setup now runs both market lookup and blockchain RPC check.
- Launch Mode and Price Alerts remain included.

## Required Railway variables

BOT_TOKEN=your Telegram BotFather token
OWNER_ID=your Telegram user id

## Optional Railway variables

PRICE_REFRESH_MINUTES=5
GROUP_SILENT_MODE=true

You can override default public RPC endpoints:

SOLANA_RPC_URL=https://...
ETHEREUM_RPC_URL=https://...
BSC_RPC_URL=https://...
BASE_RPC_URL=https://...
POLYGON_RPC_URL=https://...
ARBITRUM_RPC_URL=https://...
OPTIMISM_RPC_URL=https://...
AVALANCHE_RPC_URL=https://...

## How to deploy

Upload these files to GitHub with replacement:

- index.js
- package.json
- README.md
- railway.json
- .npmrc

Railway logs should show:

TRINTOPE Bot v3.4.0-real-apis is running.

## Notes

DEXScreener data appears only after the token has liquidity and at least one transaction on a supported DEX. Before launch, contract checks can work but price may be unavailable.
