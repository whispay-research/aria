# aria

See what an address on Robinhood Chain (id 4663) shows to everyone.

A normal address shows its balance, its history and its activity. This tool reads these facts from the chain and tells you what an observer sees.

## Command

```sh
npx -y https://github.com/whispay-research/aria/releases/download/v0.6.0/whispay-aria-0.6.0.tgz <0x address>
```

The report contains:

- the ETH and USDG balances now
- the balances 1, 7 and 30 days ago, or on the days in `--days 2,14,90`
- the number of transactions that the address sent
- a note when the address has code
- a note when the address registered a Whispay address in the ERC-6538 registry

`--contacts <n>` also shows each address that moved USDG to or from this address in the last `n` blocks. The default public node allows 100 blocks in one request, so 50,000 blocks is the limit there. With your own node, use a larger `--step`.

Give two or more addresses with `--contacts` to see what connects them: transfers between them, and other addresses that they share. An exchange or an app can also be a shared address, so a link does not show that one person owns both.

Use `--markdown` for a document. Use `--json` for JSON. Use `--rpc <url>` for your own archive node.

## Library

```ts
import { report } from "whispay-aria";

const r = await report("0x…");
r.leaks; // plain sentences
r.past;  // balances in the past, with the block and its time
```

## Limits

- The node that you use can see which address you check.
- The report reads ETH and USDG only. It does not read other tokens.
- The contact list reads USDG transfers only. An ETH transfer leaves no log.
- The report does not guess the owner of an address.

## Test

```sh
pnpm install
pnpm check && pnpm test
```

The tests use a small local node with fixed answers. They need no network.

Apache-2.0
