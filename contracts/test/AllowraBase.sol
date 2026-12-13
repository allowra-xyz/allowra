// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {AllowraLedger} from "../src/AllowraLedger.sol";
import {MockArbSys} from "./mocks/MockLayoutToken.sol";

/// @dev Loads test/fixtures/state.json (real eth_getProof output from a local chain, see scripts/make-fixtures.mjs), puts
///      the fixture contracts' code at their addresses, and offers a Merkle builder that matches the ledger's tree.
abstract contract AllowraBase is Test {
    using stdJson for string;

    string internal fx;
    AllowraLedger internal ledger;
    MockArbSys internal arb;
    address internal publisher = address(0xB0B0);
    uint256 internal snapBlock;
    uint256 internal snapTime;
    bytes internal header;
    uint32 internal day;
    uint256 internal pairCount;

    // indexes into fixture pairs (see make-fixtures.mjs)
    uint256 internal constant A_O1_S1_MAX = 0;
    uint256 internal constant A_O2_S1 = 1;
    uint256 internal constant B_O1_S2 = 2;
    uint256 internal constant W_O3_S1 = 3;
    uint256 internal constant W_O3_S2_REVOKED = 4;
    uint256 internal constant U_O2_PERMIT2 = 5;
    uint256 internal constant COPY_O4_S1 = 6;
    uint256 internal constant U_O4_S3 = 7;
    uint256 internal constant P2_U_O2_S2 = 8;
    uint256 internal constant P2_U_O2_S3_EXPIRED = 9;
    uint256 internal constant P2_A_O2_S3_MAX = 10;

    function setUp() public virtual {
        fx = vm.readFile(string.concat(vm.projectRoot(), "/test/fixtures/state.json"));
        snapBlock = fx.readUint(".blockNumber");
        snapTime = fx.readUint(".timestamp");
        header = fx.readBytes(".header");
        day = uint32(snapTime / 1 days);
        pairCount = 11;

        // contracts the ledger calls live: stock tokens (uid in slot 0) and the factory (mapping at slot 0)
        address stockA = fx.readAddress(".stockA");
        address stockB = fx.readAddress(".stockB");
        address copy = fx.readAddress(".copy");
        address factory = fx.readAddress(".factory");
        vm.etch(stockA, fx.readBytes(".stockCode"));
        vm.etch(stockB, fx.readBytes(".stockBCode"));
        vm.etch(copy, fx.readBytes(".copyCode"));
        vm.etch(factory, fx.readBytes(".factoryCode"));
        vm.store(stockA, bytes32(0), bytes32(uint256(0xa11ce)));
        vm.store(stockB, bytes32(0), bytes32(uint256(0xb0b)));
        vm.store(copy, bytes32(0), bytes32(uint256(0xa11ce)));
        vm.store(factory, keccak256(abi.encode(bytes32(uint256(0xa11ce)), uint256(0))), bytes32(uint256(uint160(stockA))));
        vm.store(factory, keccak256(abi.encode(bytes32(uint256(0xb0b)), uint256(0))), bytes32(uint256(uint160(stockB))));

        MockArbSys impl = new MockArbSys();
        vm.etch(address(0x64), address(impl).code);
        arb = MockArbSys(address(0x64));
        arb.setNumber(snapBlock + 1);
        arb.setHash(snapBlock, fx.readBytes32(".blockHash"));

        bytes32 oz = fx.readBytes32(".ozBase");
        ledger = new AllowraLedger(
            publisher,
            fx.readAddress(".permit2"),
            fx.readAddress(".weth"),
            fx.readAddress(".usdg"),
            factory,
            fx.readBytes32(".stockCodehash"),
            AllowraLedger.Layout(oz, bytes32(uint256(oz) + 1)),
            AllowraLedger.Layout(fx.readBytes32(".wethBalanceBase"), fx.readBytes32(".wethAllowanceBase")),
            AllowraLedger.Layout(fx.readBytes32(".usdgBalanceBase"), fx.readBytes32(".usdgAllowanceBase")),
            bytes32(uint256(1))
        );
        ledger.anchor(snapBlock);
    }

    // ------------------------------------------------------------------ fixture readers

    function _k(uint256 i, string memory f) internal pure returns (string memory) {
        return string.concat(".pairs[", vm.toString(i), "].", f);
    }

    function P(uint256 i) internal view returns (AllowraLedger.Pair memory p) {
        p.token = fx.readAddress(_k(i, "token"));
        p.owner = fx.readAddress(_k(i, "owner"));
        p.spender = fx.readAddress(_k(i, "spender"));
        p.via = uint8(fx.readUint(_k(i, "via")));
        p.allowance = vm.parseUint(fx.readString(_k(i, "allowance")));
        p.expiration = uint48(vm.parseUint(fx.readString(_k(i, "expiration"))));
        p.balance = vm.parseUint(fx.readString(_k(i, "balance")));
    }

    function SP(uint256 i) internal view returns (AllowraLedger.StateProof memory s) {
        s.tokenAccount = fx.readBytesArray(_k(i, "tokenAccount"));
        s.permit2Account = fx.readBytesArray(_k(i, "permit2Account"));
        s.allowanceSlot = fx.readBytesArray(_k(i, "allowanceSlot"));
        s.balanceSlot = fx.readBytesArray(_k(i, "balanceSlot"));
    }

    function key(AllowraLedger.Pair memory p) internal pure returns (uint256) {
        return uint256(keccak256(abi.encodePacked(p.token, p.owner, p.spender, p.via)));
    }

    function honestSet() internal view returns (AllowraLedger.Pair[] memory) {
        uint256[8] memory ids = [A_O1_S1_MAX, A_O2_S1, B_O1_S2, W_O3_S1, U_O2_PERMIT2, U_O4_S3, P2_U_O2_S2, P2_A_O2_S3_MAX];
        AllowraLedger.Pair[] memory ps = new AllowraLedger.Pair[](ids.length);
        for (uint256 i; i < ids.length; i++) ps[i] = P(ids[i]);
        return sorted(ps);
    }

    function sorted(AllowraLedger.Pair[] memory ps) internal pure returns (AllowraLedger.Pair[] memory) {
        for (uint256 i = 1; i < ps.length; i++) {
            for (uint256 j = i; j > 0 && key(ps[j - 1]) > key(ps[j]); j--) {
                (ps[j - 1], ps[j]) = (ps[j], ps[j - 1]);
            }
        }
        return ps;
    }

    function without(AllowraLedger.Pair[] memory ps, uint256 fixtureIndex) internal view returns (AllowraLedger.Pair[] memory out) {
        uint256 k0 = key(P(fixtureIndex));
        out = new AllowraLedger.Pair[](ps.length - 1);
        uint256 j;
        for (uint256 i; i < ps.length; i++) if (key(ps[i]) != k0) out[j++] = ps[i];
    }

    function with(AllowraLedger.Pair[] memory ps, AllowraLedger.Pair memory extra) internal pure returns (AllowraLedger.Pair[] memory out) {
        out = new AllowraLedger.Pair[](ps.length + 1);
        for (uint256 i; i < ps.length; i++) out[i] = ps[i];
        out[ps.length] = extra;
        out = sorted(out);
    }

    function indexOf(AllowraLedger.Pair[] memory ps, uint256 fixtureIndex) internal view returns (uint32) {
        uint256 k0 = key(P(fixtureIndex));
        for (uint256 i; i < ps.length; i++) if (key(ps[i]) == k0) return uint32(i);
        revert("not in set");
    }

    // ------------------------------------------------------------------ Merkle tree (same shape as the ledger)

    function leafHashes(uint32 d, uint32 v, AllowraLedger.Pair[] memory ps) internal view returns (bytes32[] memory hs) {
        hs = new bytes32[](ps.length);
        for (uint256 i; i < ps.length; i++) hs[i] = ledger.leafHash(d, v, ps[i]);
    }

    function levelsOf(bytes32[] memory leaves) internal pure returns (bytes32[][] memory levels) {
        uint256 size = 1;
        uint256 depth;
        while (size < leaves.length) {
            size <<= 1;
            depth++;
        }
        levels = new bytes32[][](depth + 1);
        bytes32[] memory layer = new bytes32[](size);
        for (uint256 i; i < leaves.length; i++) layer[i] = leaves[i];
        levels[0] = layer;
        for (uint256 l = 1; l <= depth; l++) {
            bytes32[] memory next = new bytes32[](layer.length / 2);
            for (uint256 i; i < next.length; i++) next[i] = keccak256(abi.encodePacked(layer[2 * i], layer[2 * i + 1]));
            levels[l] = next;
            layer = next;
        }
    }

    function rootOf(bytes32[][] memory levels) internal pure returns (bytes32) {
        return levels[levels.length - 1][0];
    }

    function proofOf(bytes32[][] memory levels, uint256 idx) internal pure returns (bytes32[] memory pr) {
        pr = new bytes32[](levels.length - 1);
        for (uint256 l; l < levels.length - 1; l++) {
            pr[l] = levels[l][idx ^ 1];
            idx >>= 1;
        }
    }

    /// @dev Publishes `ps` (in the given order) as version `v` of `day` and returns the tree levels.
    function publish(AllowraLedger.Pair[] memory ps, uint32 v) internal returns (bytes32[][] memory levels) {
        levels = levelsOf(leafHashes(day, v, ps));
        AllowraLedger.SpenderTotal[] memory top = new AllowraLedger.SpenderTotal[](1);
        top[0] = AllowraLedger.SpenderTotal(address(0x1111111111111111111111111111111111111111), 3, 3, 12345e8);
        vm.prank(publisher);
        ledger.publishDay(day, header, rootOf(levels), uint32(ps.length), keccak256("file"), 12345e8, 4, 4, top);
    }

    function placed(AllowraLedger.Pair[] memory ps, bytes32[][] memory levels, uint32 i)
        internal
        pure
        returns (AllowraLedger.Placed memory pl)
    {
        pl.index = i;
        pl.pair = ps[i];
        pl.proof = proofOf(levels, i);
    }

    function emptyPlaced(uint32 i) internal pure returns (AllowraLedger.Placed memory pl) {
        pl.index = i;
    }

    function faults() internal view returns (uint32) {
        (, AllowraLedger.Day memory d) = ledger.currentDay(day);
        return d.faults;
    }
}
