// Storage slots AllowraLedger checks for a pair (same as AllowraLedger.slotsOf), shared by the keeper and the site.
import { encodeAbiParameters, keccak256, pad } from "viem";

export const LAYOUT_BASES = {
  stock: ["0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00", "0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace01"],
  usdg: [pad("0x1", { size: 32 }), pad("0x3", { size: 32 })],
  weth: [pad("0x33", { size: 32 }), pad("0x34", { size: 32 })],
};
const P2_BASE = pad("0x1", { size: 32 });
const enc = (a, b) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [a, b]));

/** @param {"stock"|"usdg"|"weth"} kind @param {{token:string, owner:string, spender:string, via:number}} p */
export function pairSlots(kind, p) {
  const [bb, ab] = LAYOUT_BASES[kind];
  const balanceSlot = enc(p.owner, bb);
  const allowanceSlot = p.via === 0 ? enc(p.spender, enc(p.owner, ab)) : enc(p.spender, enc(p.token, enc(p.owner, P2_BASE)));
  return { allowanceSlot, balanceSlot };
}
