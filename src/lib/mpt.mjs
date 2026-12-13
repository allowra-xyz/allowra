// Merkle Patricia proof checks for eth_getProof output, the same rules as contracts/src/AllowraTrie.sol: each node's hash
// must be the reference in its parent (or the node itself if shorter than 32 bytes), the path must be consumed exactly, and
// no node may follow the end. Used by the keeper before shipping proofs and by the site to check them in the browser.
import { fromRlp, keccak256, toHex } from "viem";

function nibbles(hex) {
  return hex.slice(2).split("").map((c) => parseInt(c, 16));
}

function decodePath(hexBytes) {
  const n = nibbles(hexBytes);
  const flag = n[0];
  const odd = flag & 1;
  const leaf = flag >= 2;
  return { path: odd ? n.slice(1) : n.slice(2), leaf };
}

const isEmpty = (x) => x === "0x" || (Array.isArray(x) && x.length === 0);

/** Value at `keyHex` (32-byte hex, already hashed) under `root`, or null when the proof shows it absent. Throws on a bad proof.
 *  Children shorter than 32 bytes are embedded in their parent and walked without taking a proof element. */
export function mptGet(root, keyHex, proof) {
  const key = nibbles(keyHex);
  if (proof.length === 0) {
    if (root.toLowerCase() === "0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421") return null;
    throw new Error("empty proof for a non-empty trie");
  }
  let want = root.toLowerCase();
  let pos = 0;
  let i = 0;
  let node = null; // decoded node when the previous step gave an embedded child
  for (;;) {
    if (node === null) {
      if (i >= proof.length) throw new Error("proof ends before the key does");
      const raw = proof[i].toLowerCase();
      if ((raw.length - 2) / 2 >= 32 ? keccak256(raw) !== want : raw !== want) throw new Error(`proof node ${i} does not match its reference`);
      node = fromRlp(raw, "hex");
      i++;
    }
    const done = () => {
      if (i !== proof.length) throw new Error("nodes after the end");
    };
    let next;
    if (node.length === 17) {
      if (pos === key.length) {
        done();
        return isEmpty(node[16]) ? null : node[16];
      }
      next = node[key[pos]];
      pos++;
      if (isEmpty(next)) {
        done();
        return null;
      }
    } else if (node.length === 2) {
      const { path, leaf } = decodePath(node[0]);
      const rest = key.slice(pos, pos + path.length);
      const same = rest.length === path.length && rest.every((v, k) => v === path[k]);
      if (!same) {
        done();
        return null;
      }
      pos += path.length;
      if (leaf) {
        if (pos !== key.length) throw new Error("leaf before the end of the key");
        done();
        return node[1];
      }
      next = node[1];
    } else throw new Error("node is neither branch nor extension/leaf");
    if (Array.isArray(next)) node = next;
    else {
      want = next.toLowerCase();
      node = null;
    }
  }
}

/** Account fields at `who` under a state root: { exists, nonce, balance, storageRoot, codeHash }. */
export function accountAt(stateRoot, who, proof) {
  const v = mptGet(stateRoot, keccak256(who.toLowerCase()), proof);
  if (v === null) return { exists: false };
  const [nonce, balance, storageRoot, codeHash] = fromRlp(v, "hex");
  return { exists: true, nonce: BigInt(nonce === "0x" ? 0 : nonce), balance: BigInt(balance === "0x" ? 0 : balance), storageRoot, codeHash };
}

/** Storage word at slot under a storage root (0n when absent). */
export function slotAt(storageRoot, slot, proof) {
  const v = mptGet(storageRoot, keccak256(slot), proof);
  if (v === null) return 0n;
  const inner = fromRlp(v, "hex");
  return inner === "0x" ? 0n : BigInt(inner);
}

const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";

/**
 * Checks a pair's StateProof against a snapshot state root. Returns { codeHash, balance, allowanceWord } (allowanceWord is the
 * raw ERC-20 allowance, or the packed Permit2 word). Throws when any proof is wrong.
 */
export function verifyStateProof(stateRoot, { token, via, allowanceSlot, balanceSlot, proof, permit2 = PERMIT2 }) {
  const acct = accountAt(stateRoot, token, proof.tokenAccount);
  if (!acct.exists) return { codeHash: null, balance: 0n, allowanceWord: 0n };
  const balance = slotAt(acct.storageRoot, balanceSlot, proof.balanceSlot);
  let allowanceWord;
  if (via === 0) allowanceWord = slotAt(acct.storageRoot, allowanceSlot, proof.allowanceSlot);
  else {
    const p2 = accountAt(stateRoot, permit2, proof.permit2Account);
    allowanceWord = p2.exists ? slotAt(p2.storageRoot, allowanceSlot, proof.allowanceSlot) : 0n;
  }
  return { codeHash: acct.codeHash, balance, allowanceWord };
}

export const hex = toHex;
