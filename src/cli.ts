#!/usr/bin/env node
import { parseArgs } from "node:util";
import { contacts, links, report, RPC, toMarkdown, type Contacts, type Report } from "./index.ts";

const HELP = `See what an address on Robinhood Chain shows to everyone.

  whispay-aria <0x address>...

  --days <list>   days in the past for the balances (default 1,7,30)
  --contacts <n>  show who moved USDG with this address in the last n blocks
                  with two or more addresses, also show what connects them
  --step <n>      blocks in one request (default 100, the limit of the public node)
  --rpc <url>     use your own archive node (default: ${RPC})
  --markdown      print Markdown
  --json          print JSON

The node that you use can see which address you check.`;
try {
  const { values: o, positionals: list } = parseArgs({ allowPositionals: true, options: { days: { type: "string", default: "1,7,30" }, contacts: { type: "string" }, step: { type: "string", default: "100" }, rpc: { type: "string" }, markdown: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  if (o.help || !list.length) { console.log(HELP); process.exit(o.help ? 0 : 1); }
  const days = o.days.split(",").map(Number);
  const all: (Report & { contacts?: Contacts })[] = [];
  // One at a time, because a public node limits the number of requests.
  for (const a of new Set(list.map((x) => x.toLowerCase()))) all.push({ ...(await report(a, o.rpc, days)), ...(o.contacts === undefined ? {} : { contacts: await contacts(a, Number(o.contacts), { rpc: o.rpc, step: Number(o.step) }) }) });
  const joined = o.contacts !== undefined && all.length > 1 ? links(all.map((r) => r.contacts!)) : undefined;
  if (o.json) console.log(JSON.stringify(list.length === 1 ? all[0] : { reports: all, links: joined }, null, 2));
  else {
    for (const r of all) {
      if (o.markdown) { console.log(toMarkdown(r)); continue; }
      console.log(`${r.address}\nBlock ${r.block}, ${r.at}\n\n${r.leaks.map((l) => `- ${l}`).join("\n")}`);
      const c = r.contacts;
      if (c) console.log(`\nUSDG contacts in blocks ${c.fromBlock} to ${c.toBlock}: ${c.list.length}\n${c.list.map((x) => `- ${x.address}  in ${x.in}  out ${x.out}  transfers ${x.transfers}`).join("\n")}`);
      console.log("");
    }
    if (joined) console.log(joined.direct.length + joined.shared.length ? `Links\n${[...joined.direct.map(([a, b]) => `- ${a} and ${b} moved USDG between them`), ...joined.shared.map((x) => `- ${x.address} moved USDG with ${x.with.join(" and ")}`)].join("\n")}` : "Links: none in these blocks.");
  }
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
