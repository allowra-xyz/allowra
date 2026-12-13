// Leaf, key and Merkle tree of an AllowraLedger day, byte for byte the contract's (contracts/src/AllowraLedger.sol):
//   key  = keccak256(abi.encodePacked(token, owner, spender, via))            leaves sorted by key, strictly increasing
//   leaf = keccak256(bytes.concat(keccak256(abi.encode(day, version, token, owner, spender, via, allowance, expiration, balance))))
//   tree = positional, padded with zero leaves to a power of two, parent = keccak256(left . right)
// Shared by the keeper (Node) and the site (browser + server). Plain ESM so both can import it.
import { encodeAbiParameters, encodePacked, keccak256, concat } from "viem";

const LEAF_TYPES = [
  { type: "uint32" }, { type: "uint32" }, { type: "address" }, { type: "address" }, { type: "address" },
  { type: "uint8" }, { type: "uint256" }, { type: "uint48" }, { type: "uint256" },
];

/** @param {{token:string, owner:string, spender:string, via:number}} p */
export function pairKey(p) {
  return BigInt(keccak256(encodePacked(["address", "address", "address", "uint8"], [p.token, p.owner, p.spender, p.via])));
}

/** @param {number} day @param {number} version @param {{token:string, owner:string, spender:string, via:number, allowance:bigint|string, expiration:bigint|string|number, balance:bigint|string}} p */
export function leafHash(day, version, p) {
  const inner = keccak256(encodeAbiParameters(LEAF_TYPES, [day, version, p.token, p.owner, p.spender, p.via, BigInt(p.allowance), BigInt(p.expiration), BigInt(p.balance)]));
  return keccak256(inner);
}

const ZERO = "0x" + "0".repeat(64);
const hashPair = (a, b) => keccak256(concat([a, b]));

/** All levels of the tree, level 0 = padded leaves. */
export function buildLevels(leaves) {
  let size = 1;
  while (size < leaves.length) size <<= 1;
  let layer = leaves.concat(Array(size - leaves.length).fill(ZERO));
  const levels = [layer];
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) next.push(hashPair(layer[i], layer[i + 1]));
    levels.push(next);
    layer = next;
  }
  return levels;
}

export const rootOf = (levels) => levels[levels.length - 1][0];

export function proofOf(levels, index) {
  const out = [];
  let idx = index;
  for (let l = 0; l < levels.length - 1; l++) {
    out.push(levels[l][idx ^ 1]);
    idx >>= 1;
  }
  return out;
}

/** Recomputes the root from a leaf and its proof, exactly as the contract's _requireLeaf does. */
export function rootFromProof(leaf, index, proof) {
  let h = leaf;
  let idx = index;
  for (const sib of proof) {
    h = idx & 1 ? hashPair(sib, h) : hashPair(h, sib);
    idx >>= 1;
  }
  return h;
}

/** Depth the contract expects for a given leaf count. */
export function depthFor(leafCount) {
  let d = 0;
  while (1 << d < leafCount) d++;
  return d;
}
