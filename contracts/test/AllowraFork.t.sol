// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {AllowraLedger} from "../src/AllowraLedger.sol";
import {MockArbSys} from "./mocks/MockLayoutToken.sol";

/// Robinhood Chain fork test: the mainnet constructor parameters, real stock-token / USDG / WETH / Permit2 code and storage at
/// a recent block, real eth_getProof proofs (scripts/make-fork-fixture.mjs). forge has no Arbitrum precompiles, so ArbSys is a
/// stand-in that returns the real hash of the fixture block.
///   node scripts/make-fork-fixture.mjs
///   ALLOWRA_FORK_URL=http://127.0.0.1:49411 forge test --match-contract AllowraFork --evm-version cancun
contract AllowraForkTest is Test {
    using stdJson for string;

    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address constant FACTORY = 0x4783C67b63dE2B358Ac5951a7D41F47A38F3C046;
    bytes32 constant STOCK_CODEHASH = 0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630;

    string fx;
    AllowraLedger ledger;
    MockArbSys arb;
    address publisher = address(0xB0B0);
    bytes header;
    uint32 day;
    uint256 n;
    bool ready;

    function setUp() public {
        string memory url = vm.envOr("ALLOWRA_FORK_URL", string(""));
        string memory path = string.concat(vm.projectRoot(), "/test/fixtures/fork.json");
        if (bytes(url).length == 0 || !vm.exists(path)) return;
        fx = vm.readFile(path);
        uint256 block_ = fx.readUint(".blockNumber");
        vm.createSelectFork(url, block_);
        header = fx.readBytes(".header");
        day = uint32(fx.readUint(".timestamp") / 1 days);
        n = 0;
        while (vm.keyExistsJson(fx, string.concat(".pairs[", vm.toString(n), "].token"))) n++;

        MockArbSys impl = new MockArbSys();
        vm.etch(address(0x64), address(impl).code);
        arb = MockArbSys(address(0x64));
        arb.setNumber(block_ + 1);
        arb.setHash(block_, fx.readBytes32(".blockHash"));

        ledger = new AllowraLedger(
            publisher,
            PERMIT2,
            WETH,
            USDG,
            FACTORY,
            STOCK_CODEHASH,
            AllowraLedger.Layout(0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00, 0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace01),
            AllowraLedger.Layout(bytes32(uint256(0x33)), bytes32(uint256(0x34))),
            AllowraLedger.Layout(bytes32(uint256(1)), bytes32(uint256(3))),
            bytes32(uint256(1))
        );
        ledger.anchor(block_);
        ready = true;
    }

    function _k(uint256 i, string memory f) internal pure returns (string memory) {
        return string.concat(".pairs[", vm.toString(i), "].", f);
    }

    function P(uint256 i) internal view returns (AllowraLedger.Pair memory p) {
        p.token = fx.readAddress(_k(i, "token"));
        p.owner = fx.readAddress(_k(i, "owner"));
        p.spender = fx.readAddress(_k(i, "spender"));
        p.via = uint8(fx.readUint(_k(i, "via")));
        p.allowance = vm.parseUint(fx.readString(_k(i, "allowance")));
        p.expiration = uint48(fx.readUint(_k(i, "expiration")));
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

    /// pairs sorted by key, with their fixture index
    function sortedAll() internal view returns (AllowraLedger.Pair[] memory ps, uint256[] memory ids) {
        ps = new AllowraLedger.Pair[](n);
        ids = new uint256[](n);
        for (uint256 i; i < n; i++) {
            ps[i] = P(i);
            ids[i] = i;
        }
        for (uint256 i = 1; i < n; i++) {
            for (uint256 j = i; j > 0 && key(ps[j - 1]) > key(ps[j]); j--) {
                (ps[j - 1], ps[j]) = (ps[j], ps[j - 1]);
                (ids[j - 1], ids[j]) = (ids[j], ids[j - 1]);
            }
        }
    }

    function levelsOf(uint32 v, AllowraLedger.Pair[] memory ps) internal view returns (bytes32[][] memory levels) {
        uint256 size = 1;
        uint256 depth;
        while (size < ps.length) {
            size <<= 1;
            depth++;
        }
        levels = new bytes32[][](depth + 1);
        bytes32[] memory layer = new bytes32[](size);
        for (uint256 i; i < ps.length; i++) layer[i] = ledger.leafHash(day, v, ps[i]);
        levels[0] = layer;
        for (uint256 l = 1; l <= depth; l++) {
            bytes32[] memory next = new bytes32[](layer.length / 2);
            for (uint256 i; i < next.length; i++) next[i] = keccak256(abi.encodePacked(layer[2 * i], layer[2 * i + 1]));
            levels[l] = next;
            layer = next;
        }
    }

    function proofOf(bytes32[][] memory levels, uint256 idx) internal pure returns (bytes32[] memory pr) {
        pr = new bytes32[](levels.length - 1);
        for (uint256 l; l < levels.length - 1; l++) {
            pr[l] = levels[l][idx ^ 1];
            idx >>= 1;
        }
    }

    function publish(AllowraLedger.Pair[] memory ps, uint32 v) internal returns (bytes32[][] memory levels) {
        levels = levelsOf(v, ps);
        AllowraLedger.SpenderTotal[] memory top = new AllowraLedger.SpenderTotal[](0);
        vm.prank(publisher);
        ledger.publishDay(day, header, levels[levels.length - 1][0], uint32(ps.length), keccak256("fork"), 0, 1, 1, top);
    }

    function test_fork_realStateProofsProveEverySample() public {
        if (!ready) return;
        (AllowraLedger.Pair[] memory ps, uint256[] memory ids) = sortedAll();
        bytes32[][] memory levels = publish(ps, 1);
        vm.roll(block.number + 2);
        // the seed is the hash of publishBlock + 1
        (, AllowraLedger.Day memory d) = ledger.currentDay(day);
        arb.setNumber(d.publishBlock + 3);
        arb.setHash(d.publishBlock + 1, keccak256("seed"));
        ledger.drawSample(day);
        for (uint256 k; k < 16; k++) {
            uint32 idx = ledger.sampleIndex(day, k);
            AllowraLedger.StateProof memory sp = SP(ids[idx]);
            bytes32[] memory pr = proofOf(levels, idx);
            assertTrue(ledger.proveSample(day, k, ps[idx], pr, sp), "real proof must prove the real leaf");
        }
        (, d) = ledger.currentDay(day);
        assertEq(d.faults, 0);
        assertEq(d.provenMask, type(uint16).max);
    }

    function test_fork_wrongBalanceIsAFaultAgainstRealState() public {
        if (!ready) return;
        (AllowraLedger.Pair[] memory ps, uint256[] memory ids) = sortedAll();
        ps[0].balance += 1;
        bytes32[][] memory levels = publish(ps, 1);
        AllowraLedger.StateProof memory sp = SP(ids[0]);
        bytes32[] memory pr = proofOf(levels, 0);
        ledger.challengeLeaf(day, 0, ps[0], pr, sp);
        (, AllowraLedger.Day memory d) = ledger.currentDay(day);
        assertEq(d.faults, 1);
        // the honest leaf next to it cannot be challenged
        if (ps.length > 1) {
            AllowraLedger.StateProof memory sp1 = SP(ids[1]);
            bytes32[] memory pr1 = proofOf(levels, 1);
            vm.expectRevert(AllowraLedger.NothingWrong.selector);
            ledger.challengeLeaf(day, 1, ps[1], pr1, sp1);
        }
    }

    function test_fork_omittedRealPairIsAFault() public {
        if (!ready) return;
        (AllowraLedger.Pair[] memory all, uint256[] memory ids) = sortedAll();
        // leave out the middle pair
        uint256 miss = all.length / 2;
        AllowraLedger.Pair[] memory ps = new AllowraLedger.Pair[](all.length - 1);
        uint256 j;
        for (uint256 i; i < all.length; i++) if (i != miss) ps[j++] = all[i];
        bytes32[][] memory levels = publish(ps, 1);
        AllowraLedger.Placed memory left;
        AllowraLedger.Placed memory right;
        if (miss == 0) left.index = type(uint32).max;
        else {
            left.index = uint32(miss - 1);
            left.pair = ps[miss - 1];
            left.proof = proofOf(levels, miss - 1);
        }
        if (miss >= ps.length) right.index = uint32(ps.length);
        else {
            right.index = uint32(miss);
            right.pair = ps[miss];
            right.proof = proofOf(levels, miss);
        }
        AllowraLedger.StateProof memory sp = SP(ids[miss]);
        ledger.challengeOmission(day, all[miss], sp, left, right);
        (, AllowraLedger.Day memory d) = ledger.currentDay(day);
        assertEq(d.faults, 1);
    }

    function test_fork_realStockTokenIsInScope() public {
        if (!ready) return;
        for (uint256 i; i < n; i++) {
            AllowraLedger.Pair memory p = P(i);
            if (p.token == WETH || p.token == USDG) continue;
            assertEq(p.token.codehash, STOCK_CODEHASH, "fixture stock token carries the proxy code");
        }
    }
}
