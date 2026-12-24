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
  const address = getAddress(input), c = createPublicClient({ transport: http(url) }), id = await c.getChainId();
  if (id !== CHAIN_ID) throw new Error(`This node is on chain ${id}. Use a node of Robinhood Chain (${CHAIN_ID}).`);
  const head = await c.getBlock(), n = head.number;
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
