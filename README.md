# TRINTOPE Bot v3.2 Launch Mode + Price Alerts

Official TRINTOPE Telegram bot with:

- private user menu
- group silent mode
- admin panel in Telegram
- Auto Contract Setup through DEXScreener
- automatic chart/buy link detection
- live price, liquidity, volume, market cap
- automatic periodic price refresh
- Launch Mode
- owner price alerts for big price moves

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
2. Send contract address, or chain + contract:

```text
solana CONTRACT_ADDRESS
bsc 0xCONTRACT_ADDRESS
base 0xCONTRACT_ADDRESS
```

3. Press `Launch Mode`.

Launch Mode automatically sets:

```text
Status = LIVE
Auto Price = ON
Price Alerts = ON
```

## Price alerts

Price alerts are sent to `OWNER_ID` when price moves from the last alert baseline by the configured threshold.

Default thresholds:

```text
Up: 10%
Down: 10%
```

You can edit them in Admin Panel:

```text
Alert Up %
Alert Down %
```

## Important

Only one Railway service may run with the same Telegram bot token. If you see `409 Conflict`, stop/delete the old service or revoke the token in BotFather.
