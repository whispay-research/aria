#!/usr/bin/env node
import { parseArgs } from "node:util";
import { contacts, report, RPC } from "./index.ts";

const HELP = `See what an address on Robinhood Chain shows to everyone.

  whispay-aria <0x address>

  --contacts <n>  show who moved USDG with this address in the last n blocks
  --step <n>      blocks in one request (default 100, the limit of the public node)
  --rpc <url>     use your own archive node (default: ${RPC})
  --json          print JSON

The node that you use can see which address you check.`;
try {
  const { values: o, positionals: [address] } = parseArgs({ allowPositionals: true, options: { contacts: { type: "string" }, step: { type: "string", default: "100" }, rpc: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  if (o.help || !address) { console.log(HELP); process.exit(o.help ? 0 : 1); }
  const r = await report(address, o.rpc), c = o.contacts === undefined ? undefined : await contacts(address, Number(o.contacts), { rpc: o.rpc, step: Number(o.step) });
  if (o.json) console.log(JSON.stringify(c ? { ...r, contacts: c } : r, null, 2));
  else {
    console.log(`${r.address}\nBlock ${r.block}, ${r.at}\n\n${r.leaks.map((l) => `- ${l}`).join("\n")}`);
    if (c) console.log(`\nUSDG contacts in blocks ${c.fromBlock} to ${c.toBlock}: ${c.list.length}\n${c.list.map((x) => `- ${x.address}  in ${x.in}  out ${x.out}  transfers ${x.transfers}`).join("\n")}`);
  }
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
