// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AllowraBase} from "./AllowraBase.sol";
import {AllowraLedger} from "../src/AllowraLedger.sol";
import {Test} from "forge-std/Test.sol";

/// Random callers throw every permissionless call at an honest day: random leaf indices, mutated or swapped pairs, real and
/// wrong state proofs (of other pairs), random neighbours for omissions and order claims, random gas. Nothing may ever stick
/// as a fault and the day can never be republished.
contract Hostile is Test {
    AllowraLedger public ledger;
    uint32 public day;
    AllowraLedger.Pair[] public pairs; // published (sorted) honest set
    AllowraLedger.Pair[] public others; // every fixture pair, open or not, in or out of scope
    mapping(uint256 => bytes32[]) internal proofs; // merkle proof per leaf index
    mapping(uint256 => AllowraLedger.StateProof) internal sps; // state proof per fixture pair
    uint256 public calls;

    constructor(AllowraLedger l, uint32 d) {
        ledger = l;
        day = d;
    }

    function load(AllowraLedger.Pair[] memory ps, bytes32[][] memory pr, AllowraLedger.Pair[] memory all, AllowraLedger.StateProof[] memory allSp)
        external
    {
        for (uint256 i; i < ps.length; i++) {
            pairs.push(ps[i]);
            proofs[i] = pr[i];
        }
        for (uint256 i; i < all.length; i++) {
            others.push(all[i]);
            sps[i] = allSp[i];
        }
    }

    function _pair(uint256 s) internal view returns (AllowraLedger.Pair memory p) {
        p = s % 3 == 0 ? others[s % others.length] : pairs[s % pairs.length];
    }

    function _mutate(AllowraLedger.Pair memory p, uint256 s) internal pure returns (AllowraLedger.Pair memory) {
        uint256 m = s % 5;
        if (m == 1) p.allowance ^= (s >> 8) | 1;
        if (m == 2) p.balance ^= (s >> 8) | 1;
        if (m == 3) p.expiration = uint48(s >> 16);
        if (m == 4) p.via = uint8(s >> 3) % 2;
        return p;
    }

    function _placed(uint256 s) internal view returns (AllowraLedger.Placed memory pl) {
        uint256 i = s % (pairs.length + 2);
        if (i >= pairs.length) {
            pl.index = i == pairs.length ? type(uint32).max : uint32(pairs.length);
            return pl;
        }
        pl.index = uint32(i);
        pl.pair = pairs[i];
        pl.proof = proofs[i];
    }

    function leaf(uint256 s, uint256 gasSeed) external {
        calls++;
        uint256 i = s % pairs.length;
        AllowraLedger.Pair memory p = _mutate(pairs[i], s >> 32);
        uint256 g = 60_000 + (gasSeed % 1_500_000);
        try ledger.challengeLeaf{gas: g}(day, uint32(i), p, proofs[i], sps[(s >> 64) % others.length]) {} catch {}
    }

    function omission(uint256 s, uint256 a, uint256 b, uint256 gasSeed) external {
        calls++;
        AllowraLedger.Pair memory p = _pair(s);
        uint256 g = 60_000 + (gasSeed % 1_500_000);
        try ledger.challengeOmission{gas: g}(day, p, sps[(s >> 64) % others.length], _placed(a), _placed(b)) {} catch {}
    }

    function order(uint256 a, uint256 b) external {
        calls++;
        try ledger.challengeOrder(day, _placed(a), _placed(b)) {} catch {}
    }

    function scope(uint256 s, uint256 gasSeed) external {
        calls++;
        uint256 i = s % pairs.length;
        uint256 g = 60_000 + (gasSeed % 1_500_000);
        try ledger.challengeScope{gas: g}(day, uint32(i), pairs[i], proofs[i], sps[(s >> 64) % others.length].tokenAccount) {} catch {}
    }

    function anchorAny(uint256 n) external {
        calls++;
        try ledger.anchor(n % 1_000) {} catch {}
    }
}

contract AllowraInvariantTest is AllowraBase {
    Hostile h;

    function setUp() public override {
        super.setUp();
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory levels = publish(ps, 1);
        bytes32[][] memory pr = new bytes32[][](ps.length);
        for (uint256 i; i < ps.length; i++) pr[i] = proofOf(levels, i);
        AllowraLedger.Pair[] memory all = new AllowraLedger.Pair[](pairCount);
        AllowraLedger.StateProof[] memory allSp = new AllowraLedger.StateProof[](pairCount);
        for (uint256 i; i < pairCount; i++) {
            all[i] = P(i);
            allSp[i] = SP(i);
        }
        h = new Hostile(ledger, day);
        h.load(ps, pr, all, allSp);
        targetContract(address(h));
        bytes4[] memory sel = new bytes4[](5);
        sel[0] = Hostile.leaf.selector;
        sel[1] = Hostile.omission.selector;
        sel[2] = Hostile.order.selector;
        sel[3] = Hostile.scope.selector;
        sel[4] = Hostile.anchorAny.selector;
        targetSelector(FuzzSelector({addr: address(h), selectors: sel}));
    }

    function invariant_honestDayNeverFaults() public view {
        (uint32 v, AllowraLedger.Day memory d) = ledger.currentDay(day);
        assertEq(d.faults, 0, "an honest day got a fault");
        assertEq(v, 1, "an honest day was republished");
    }
}
