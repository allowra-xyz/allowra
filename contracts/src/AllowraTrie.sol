// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title AllowraTrie
/// @notice Minimal RLP reader and Merkle-Patricia proof walker, enough to read an account and a storage slot out of an
///         Ethereum-format state root (Robinhood Chain is an Arbitrum Nitro chain: its block headers and state trie use the
///         Ethereum formats). Proofs are the `accountProof` / `storageProof[i].proof` arrays returned by `eth_getProof`.
/// @dev Every read is bounds-checked; malformed input reverts. Inclusion and exclusion proofs are both supported: a key
///      that is not in the trie returns `found = false`, and the walker insists that the proof ends exactly where the
///      path diverges, so extra trailing nodes are rejected.
library AllowraTrie {
    error RlpMalformed();
    error ProofMalformed();
    error ProofHashMismatch();

    bytes32 internal constant EMPTY_TRIE = 0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421;
    bytes32 internal constant EMPTY_CODE = 0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470;

    struct Item {
        uint256 ptr; // memory pointer to the first byte of the item (its prefix)
        uint256 len; // total length including the prefix
    }

    // ------------------------------------------------------------------ RLP

    function toItem(bytes memory b) internal pure returns (Item memory it) {
        uint256 p;
        assembly {
            p := add(b, 32)
        }
        it = Item(p, b.length);
    }

    function _byteAt(uint256 p) private pure returns (uint256 v) {
        assembly {
            v := byte(0, mload(p))
        }
    }

    function _beUint(uint256 p, uint256 n) private pure returns (uint256 v) {
        if (n > 32) revert RlpMalformed();
        if (n == 0) return 0;
        assembly {
            v := shr(mul(8, sub(32, n)), mload(p))
        }
    }

    /// @return start memory pointer of the payload, plen payload length, isList whether the item is a list
    function payload(Item memory it) internal pure returns (uint256 start, uint256 plen, bool isList) {
        if (it.len == 0) revert RlpMalformed();
        uint256 b0 = _byteAt(it.ptr);
        uint256 hdr;
        if (b0 < 0x80) {
            return (it.ptr, 1, false);
        } else if (b0 < 0xb8) {
            hdr = 1;
            plen = b0 - 0x80;
            if (plen == 1 && it.len > 1 && _byteAt(it.ptr + 1) < 0x80) revert RlpMalformed();
        } else if (b0 < 0xc0) {
            uint256 ll = b0 - 0xb7;
            if (it.len < 1 + ll) revert RlpMalformed();
            hdr = 1 + ll;
            plen = _beUint(it.ptr + 1, ll);
            if (plen < 56) revert RlpMalformed();
        } else if (b0 < 0xf8) {
            hdr = 1;
            plen = b0 - 0xc0;
            isList = true;
        } else {
            uint256 ll = b0 - 0xf7;
            if (it.len < 1 + ll) revert RlpMalformed();
            hdr = 1 + ll;
            plen = _beUint(it.ptr + 1, ll);
            if (plen < 56) revert RlpMalformed();
            isList = true;
        }
        if (hdr + plen != it.len) revert RlpMalformed();
        start = it.ptr + hdr;
    }

    /// @dev Length of the item that starts at p, given at most `max` bytes are available.
    function _itemLen(uint256 p, uint256 max) private pure returns (uint256) {
        if (max == 0) revert RlpMalformed();
        uint256 b0 = _byteAt(p);
        uint256 total;
        if (b0 < 0x80) total = 1;
        else if (b0 < 0xb8) total = 1 + b0 - 0x80;
        else if (b0 < 0xc0) {
            uint256 ll = b0 - 0xb7;
            if (max < 1 + ll) revert RlpMalformed();
            total = 1 + ll + _beUint(p + 1, ll);
        } else if (b0 < 0xf8) total = 1 + b0 - 0xc0;
        else {
            uint256 ll = b0 - 0xf7;
            if (max < 1 + ll) revert RlpMalformed();
            total = 1 + ll + _beUint(p + 1, ll);
        }
        if (total > max) revert RlpMalformed();
        return total;
    }

    function readList(Item memory it) internal pure returns (Item[] memory items) {
        (uint256 p, uint256 plen, bool isList) = payload(it);
        if (!isList) revert RlpMalformed();
        uint256 end = p + plen;
        uint256 n;
        for (uint256 q = p; q < end; n++) q += _itemLen(q, end - q);
        items = new Item[](n);
        uint256 i;
        for (uint256 q = p; q < end; i++) {
            uint256 l = _itemLen(q, end - q);
            items[i] = Item(q, l);
            q += l;
        }
    }

    function readBytes(Item memory it) internal pure returns (bytes memory out) {
        (uint256 p, uint256 plen, bool isList) = payload(it);
        if (isList) revert RlpMalformed();
        out = new bytes(plen);
        uint256 dst;
        assembly {
            dst := add(out, 32)
        }
        _copy(p, dst, plen);
    }

    function readUint(Item memory it) internal pure returns (uint256) {
        (uint256 p, uint256 plen, bool isList) = payload(it);
        if (isList || plen > 32) revert RlpMalformed();
        return _beUint(p, plen);
    }

    function readBytes32(Item memory it) internal pure returns (bytes32 v) {
        (uint256 p, uint256 plen, bool isList) = payload(it);
        if (isList || plen != 32) revert RlpMalformed();
        assembly {
            v := mload(p)
        }
    }

    function rawBytes(Item memory it) internal pure returns (bytes memory out) {
        out = new bytes(it.len);
        uint256 dst;
        assembly {
            dst := add(out, 32)
        }
        _copy(it.ptr, dst, it.len);
    }

    function _copy(uint256 src, uint256 dst, uint256 len) private pure {
        assembly {
            mcopy(dst, src, len)
        }
    }

    // ------------------------------------------------------------------ Merkle-Patricia trie

    function _nibble(bytes32 key, uint256 i) private pure returns (uint256) {
        return (uint256(key) >> (252 - 4 * i)) & 0xf;
    }

    /// @notice Walks a proof for a 32-byte trie key (keccak of the address or slot) from `root`.
    /// @return found whether the key is in the trie; value the RLP payload stored at the key (only when found)
    function get(bytes32 root, bytes32 key, bytes[] memory proof) internal pure returns (bool found, bytes memory value) {
        if (proof.length == 0) {
            if (root == EMPTY_TRIE) return (false, "");
            revert ProofMalformed();
        }
        bytes memory node = proof[0];
        if (keccak256(node) != root) revert ProofHashMismatch();
        uint256 next = 1; // index of the next proof element to consume
        uint256 k; // nibbles of the key consumed
        Item memory cur = toItem(node);
        while (true) {
            Item[] memory items = readList(cur);
            Item memory child;
            if (items.length == 17) {
                if (k == 64) revert ProofMalformed(); // fixed 32-byte keys never end on a branch
                child = items[_nibble(key, k)];
                k += 1;
            } else if (items.length == 2) {
                bytes memory path = readBytes(items[0]);
                if (path.length == 0) revert ProofMalformed();
                uint256 flag = uint8(path[0]) >> 4;
                if (flag > 3) revert ProofMalformed();
                bool odd = flag & 1 == 1;
                bool leaf = flag >= 2;
                if (!odd && (uint8(path[0]) & 0xf) != 0) revert ProofMalformed();
                uint256 plen = path.length * 2 - (odd ? 1 : 2);
                bool matches = k + plen <= 64;
                for (uint256 j; matches && j < plen; j++) {
                    uint256 pos = j + (odd ? 1 : 2);
                    uint256 nib = (uint8(path[pos / 2]) >> (pos % 2 == 0 ? 4 : 0)) & 0xf;
                    if (nib != _nibble(key, k + j)) matches = false;
                }
                if (!matches) {
                    if (next != proof.length) revert ProofMalformed();
                    return (false, "");
                }
                k += plen;
                if (leaf) {
                    if (k != 64 || next != proof.length) revert ProofMalformed();
                    return (true, readBytes(items[1]));
                }
                child = items[1];
            } else {
                revert ProofMalformed();
            }
            // follow the child reference
            (, uint256 clen, bool cList) = payload(child);
            if (cList) {
                // node shorter than 32 bytes, embedded in its parent
                cur = child;
                continue;
            }
            if (clen == 0) {
                if (next != proof.length) revert ProofMalformed();
                return (false, "");
            }
            if (clen != 32) revert ProofMalformed();
            bytes32 h = readBytes32(child);
            if (next >= proof.length) revert ProofMalformed();
            node = proof[next++];
            if (node.length < 32 || keccak256(node) != h) revert ProofHashMismatch();
            cur = toItem(node);
        }
    }

    /// @notice Reads an account from a state root: storage root and code hash (empty values when the account is absent).
    function account(bytes32 stateRoot, address who, bytes[] memory proof)
        internal
        pure
        returns (bool exists, bytes32 storageRoot, bytes32 codeHash)
    {
        (bool found, bytes memory v) = get(stateRoot, keccak256(abi.encodePacked(who)), proof);
        if (!found) return (false, EMPTY_TRIE, EMPTY_CODE);
        Item[] memory f = readList(toItem(v));
        if (f.length != 4) revert ProofMalformed();
        return (true, readBytes32(f[2]), readBytes32(f[3]));
    }

    /// @notice Reads one storage word from an account's storage root (0 when the slot is absent).
    function slot(bytes32 storageRoot, bytes32 slotKey, bytes[] memory proof) internal pure returns (uint256) {
        (bool found, bytes memory v) = get(storageRoot, keccak256(abi.encodePacked(slotKey)), proof);
        if (!found) return 0;
        return readUint(toItem(v));
    }
}
