import { createPublicClient, erc20Abi, formatUnits, getAddress, http, isAddress, keccak256, parseAbi, toHex, type Hex } from "viem";

export const CHAIN_ID = 4663;
export const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
/** ERC-6538. The registry connects a 0x address to a Whispay address. */
export const REGISTRY = "0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538";
const SCHEME_ID = BigInt(keccak256(toHex("whispay.xwing-secp256k1.v1")));
const registry = parseAbi(["function stealthMetaAddressOf(address registrant, uint256 schemeId) view returns (bytes)"]);
/** A public archive node. A pruned node does not have old balances. */
export const RPC = "https://robinhood.drpc.org";
export type Point = { days: number; block: number; at: string; eth: string; usdg: string };
export type Report = { address: Hex; block: number; at: string; eth: string; usdg: string; sent: number; contract: boolean; registered: boolean; past: Point[]; leaks: string[] };

export type Contact = { address: Hex; in: string; out: string; transfers: number };
export type Contacts = { address: Hex; fromBlock: number; toBlock: number; list: Contact[] };
const transfer = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);
/** Each address that moved USDG to or from this address in the last blocks. A public node allows 100 blocks in one request. */
export async function contacts(input: string, blocks: number, o: { rpc?: string; step?: number } = {}): Promise<Contacts> {
  if (!isAddress(input, { strict: false })) throw new Error("Type a full address. It starts with 0x and has 42 characters.");
  const step = o.step ?? 100;
  if (!Number.isInteger(blocks) || blocks < 1 || !Number.isInteger(step) || step < 1 || blocks / step > 500) throw new Error("Use 1 block or more, and 500 requests at most. Your own node allows a larger step.");
  const address = getAddress(input), c = await connect(o.rpc), to = await c.getBlockNumber(), from = to - BigInt(blocks) + 1n > 0n ? to - BigInt(blocks) + 1n : 0n;
  const seen = new Map<Hex, { in: bigint; out: bigint; transfers: number }>();
  for (let a = from; a <= to; a += BigInt(step)) {
    const range = { address: USDG, abi: transfer, eventName: "Transfer", fromBlock: a, toBlock: a + BigInt(step) - 1n < to ? a + BigInt(step) - 1n : to, strict: true } as const;
    const [got, gave] = await Promise.all([c.getContractEvents({ ...range, args: { to: address } }), c.getContractEvents({ ...range, args: { from: address } })]);
    // A transfer to itself is in both lists and has no other person.
    for (const l of [...got, ...gave]) {
      const mine = l.args.to === address, other = mine ? l.args.from : l.args.to;
      if (other === address) continue;
      const x = seen.get(other) ?? { in: 0n, out: 0n, transfers: 0 };
      x[mine ? "in" : "out"] += l.args.value; x.transfers++; seen.set(other, x);
    }
  }
  return { address, fromBlock: Number(from), toBlock: Number(to), list: [...seen].map(([k, x]) => ({ address: k, in: formatUnits(x.in, 6), out: formatUnits(x.out, 6), transfers: x.transfers })).sort((p, q) => q.transfers - p.transfers) };
}
export type Links = { direct: [Hex, Hex][]; shared: { address: Hex; with: Hex[] }[] };
/** What connects a group of addresses: transfers between them, and other addresses that two or more of them used. */
export function links(all: Contacts[]): Links {
  const group = new Set(all.map((c) => c.address)), direct = new Map<string, [Hex, Hex]>(), others = new Map<Hex, Set<Hex>>();
  for (const c of all) for (const { address } of c.list) {
    if (group.has(address)) { const pair = [c.address, address].sort() as [Hex, Hex]; direct.set(pair.join(), pair); }
    else others.set(address, (others.get(address) ?? new Set<Hex>()).add(c.address));
  }
  return { direct: [...direct.values()], shared: [...others].filter(([, w]) => w.size > 1).map(([address, w]) => ({ address, with: [...w] })) };
}
async function connect(url = RPC) {
  const c = createPublicClient({ transport: http(url) }), id = await c.getChainId();
  if (id !== CHAIN_ID) throw new Error(`This node is on chain ${id}. Use a node of Robinhood Chain (${CHAIN_ID}).`);
  return c;
}

/** Text for each fact that an observer gets with no permission. It states only what the chain shows. */
export function explain(r: Omit<Report, "leaks">): string[] {
  const out = [`Balance: everyone can see ${r.eth} ETH and ${r.usdg} USDG.`];
  if (r.contract) out.push("Code: this address has code. The code and its calls are public.");
  out.push(r.sent ? `Activity: this address sent ${r.sent} transaction${r.sent === 1 ? "" : "s"}. The time, the target and the data of each one are public.` : "Activity: this address sent no transaction.");
  if (r.registered) out.push("Whispay: this address registered a Whispay address. Everyone can see the registration. The payments to it do not show this address.");
  for (const p of r.past) if (p.usdg !== r.usdg || p.eth !== r.eth) out.push(`History: ${p.days} day${p.days === 1 ? "" : "s"} ago it held ${p.eth} ETH and ${p.usdg} USDG.`);
  return out;
}

export async function report(input: string, url = RPC, days = [1, 7, 30]): Promise<Report> {
  if (!isAddress(input, { strict: false })) throw new Error("Type a full address. It starts with 0x and has 42 characters.");
  if (days.length > 30 || days.some((d) => !Number.isInteger(d) || d < 1 || d > 3650)) throw new Error("Use 30 days values at most. Each one is a whole number from 1 to 3650.");
  const address = getAddress(input), c = await connect(url), head = await c.getBlock(), n = head.number;
  const held = async (blockNumber: bigint) => {
    const [eth, usdg] = await Promise.all([c.getBalance({ address, blockNumber }), c.readContract({ address: USDG, abi: erc20Abi, functionName: "balanceOf", args: [address], blockNumber })]);
    return { eth: formatUnits(eth, 18), usdg: formatUnits(usdg, 6) };
  };
  const time = (t: bigint) => new Date(Number(t) * 1000).toISOString();
  const [now, sent, code, meta, ref] = await Promise.all([held(n), c.getTransactionCount({ address, blockNumber: n }), c.getCode({ address, blockNumber: n }), c.readContract({ address: REGISTRY, abi: registry, functionName: "stealthMetaAddressOf", args: [address, SCHEME_ID], blockNumber: n }), n > 500_000n ? c.getBlock({ blockNumber: n - 500_000n }) : null]);
  // Block time changes, so the last 500,000 blocks give the estimate. Each point shows the real time of its block.
  const secs = ref ? Number(head.timestamp - ref.timestamp) / 500_000 : 0;
  const past = secs > 0 ? await Promise.all(days.map((d) => ({ d, b: n - BigInt(Math.round((d * 86400) / secs)) })).filter((x) => x.b > 0n).map(async ({ d, b }) => {
    const [block, h] = await Promise.all([c.getBlock({ blockNumber: b }), held(b)]);
    return { days: d, block: Number(b), at: time(block.timestamp), ...h };
  })) : [];
  const r = { address, block: Number(n), at: time(head.timestamp), ...now, sent, contract: !!code && code !== "0x", registered: meta !== "0x", past };
  return { ...r, leaks: explain(r) };
}

/** The report as Markdown, for a document or an issue. All values come from the chain, so no text needs an escape. */
export function toMarkdown(r: Report & { contacts?: Contacts }) {
  const rows = [["Now", r.at, r.eth, r.usdg], ...r.past.map((p) => [`${p.days} day${p.days === 1 ? "" : "s"} ago`, p.at, p.eth, p.usdg])];
  const out = [`## ${r.address}`, "", `Block ${r.block}`, "", ...r.leaks.map((l) => `- ${l}`), "", "| | Time | ETH | USDG |", "|---|---|---|---|", ...rows.map((x) => `| ${x.join(" | ")} |`)];
  if (r.contacts) out.push("", `USDG contacts in blocks ${r.contacts.fromBlock} to ${r.contacts.toBlock}: ${r.contacts.list.length}`, ...(r.contacts.list.length ? ["", "| Address | In | Out | Transfers |", "|---|---|---|---|", ...r.contacts.list.map((x) => `| ${x.address} | ${x.in} | ${x.out} | ${x.transfers} |`)] : []));
  return `${out.join("\n")}\n`;
}
