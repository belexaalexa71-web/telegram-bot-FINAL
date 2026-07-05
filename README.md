# TRINTOPE Bot v3.1 Auto Price

Official TRINTOPE Telegram bot with:

- private user menu
- group silent mode
- admin panel in Telegram
- contract setup from Telegram
- automatic DEXScreener pair detection
- automatic chart/buy link detection
- live price, liquidity, volume, market cap
- automatic periodic price refresh

## Required Railway variables

```text
BOT_TOKEN=your_bot_token_from_BotFather
OWNER_ID=your_numeric_telegram_id
```

Optional:

```text
ADMIN_IDS=123,456
DATABASE_URL=postgres_url_from_railway
GROUP_SILENT_MODE=true
PRICE_REFRESH_MINUTES=5
```

## Admin usage

Open the bot in private chat:

```text
/admin
```

Recommended launch flow:

1. Press `Auto Contract Setup`.
2. Send contract address.
3. If known, send chain and contract together:

```text
solana CONTRACT_ADDRESS
bsc 0xCONTRACT_ADDRESS
base 0xCONTRACT_ADDRESS
```

The bot will try to find the best DEX pair through DEXScreener and automatically save:

- chain
- pair address
- token name/symbol
- chart link
- buy link
- price
- liquidity
- volume
- market cap

## Useful admin commands

```text
/myid
/admin
/autocontract <contract>
/autocontract solana <contract>
/refreshprice
/setcontract <contract>
/setchain solana
/settings
```

## User commands

```text
/start
/price
/chart
/buy
/links
/help
```

## Important

Only one Railway service may run with the same Telegram bot token. If you see `409 Conflict`, stop/delete the old service or revoke the token in BotFather.
