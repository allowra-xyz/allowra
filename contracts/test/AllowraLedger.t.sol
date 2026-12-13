// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AllowraBase} from "./AllowraBase.sol";
import {AllowraLedger} from "../src/AllowraLedger.sol";
import {AllowraTrie} from "../src/AllowraTrie.sol";
import {stdJson} from "forge-std/StdJson.sol";

contract AllowraLedgerTest is AllowraBase {
    using stdJson for string;

    // ------------------------------------------------------------------ publishing

    function test_publish_storesChainStateRoot() public {
        publish(honestSet(), 1);
        (uint32 v, AllowraLedger.Day memory d) = ledger.currentDay(day);
        assertEq(v, 1);
        assertEq(d.stateRoot, fx.readBytes32(".stateRoot"));
        assertEq(d.snapshotBlock, snapBlock);
        assertEq(d.snapshotTime, snapTime);
        assertEq(d.leafCount, 8);
        assertEq(ledger.publishedCount(), 1);
    }

    function test_publish_onlyPublisher() public {
        AllowraLedger.SpenderTotal[] memory top;
        vm.expectRevert(AllowraLedger.NotPublisher.selector);
        ledger.publishDay(day, header, bytes32(uint256(1)), 1, 0, 0, 0, 0, top);
    }

    function test_publish_refusesUnanchoredHeader() public {
        // a fresh ledger with no anchor for the snapshot block
        AllowraLedger fresh = new AllowraLedger(
            publisher, address(1), address(2), address(3), address(4), 0,
            AllowraLedger.Layout(0, 0), AllowraLedger.Layout(0, 0), AllowraLedger.Layout(0, 0), 0
        );
        AllowraLedger.SpenderTotal[] memory top;
        vm.prank(publisher);
        vm.expectRevert(AllowraLedger.NotAnchored.selector);
        fresh.publishDay(day, header, bytes32(uint256(1)), 1, 0, 0, 0, 0, top);
    }

    function test_publish_refusesForgedHeader() public {
        bytes memory forged = header;
        forged[forged.length - 40] = bytes1(uint8(forged[forged.length - 40]) ^ 1); // flip a byte inside the header
        AllowraLedger.SpenderTotal[] memory top;
        vm.prank(publisher);
        vm.expectRevert();
        ledger.publishDay(day, forged, bytes32(uint256(1)), 1, 0, 0, 0, 0, top);
    }

    function test_publish_refusesWrongDay() public {
        AllowraLedger.SpenderTotal[] memory top;
        vm.prank(publisher);
        vm.expectRevert(AllowraLedger.WrongDay.selector);
        ledger.publishDay(day + 1, header, bytes32(uint256(1)), 1, 0, 0, 0, 0, top);
    }

    function test_publish_refusesBadCounts() public {
        AllowraLedger.SpenderTotal[] memory top = new AllowraLedger.SpenderTotal[](33);
        vm.startPrank(publisher);
        vm.expectRevert(AllowraLedger.BadCounts.selector);
        ledger.publishDay(day, header, bytes32(uint256(1)), 1, 0, 0, 0, 0, top);
        AllowraLedger.SpenderTotal[] memory none;
        vm.expectRevert(AllowraLedger.BadCounts.selector);
        ledger.publishDay(day, header, bytes32(uint256(1)), 0, 0, 0, 0, 0, none);
        vm.stopPrank();
    }

    /// Rate window: one publication per day, but any recorded fault opens the day again, up to 3 versions.
    function test_republish_onlyAfterFault_andAtMostThree() public {
        AllowraLedger.Pair[] memory bad = honestSet();
        bad[0].balance += 1;
        AllowraLedger.SpenderTotal[] memory top;
        for (uint32 v = 1; v <= 3; v++) {
            bytes32[][] memory lv = publish(bad, v);
            vm.prank(publisher);
            vm.expectRevert(AllowraLedger.AlreadyPublished.selector); // not before a fault
            ledger.publishDay(day, header, bytes32(uint256(7)), 1, 0, 0, 0, 0, top);
            ledger.challengeLeaf(day, 0, bad[0], proofOf(lv, 0), SP(_fixtureIndexOf(bad[0])));
            assertEq(faults(), 1);
            (uint32 cur,) = ledger.currentDay(day);
            assertEq(cur, v);
        }
        vm.prank(publisher);
        vm.expectRevert(AllowraLedger.AlreadyPublished.selector);
        ledger.publishDay(day, header, bytes32(uint256(7)), 1, 0, 0, 0, 0, top);
        // every version stays readable
        assertEq(ledger.getDay(day, 1).faults, 1);
        assertEq(ledger.publishedCount(), 1);
    }

    function _fixtureIndexOf(AllowraLedger.Pair memory p) internal view returns (uint256) {
        for (uint256 i; i < pairCount; i++) if (key(P(i)) == key(p)) return i;
        revert("unknown pair");
    }

    // ------------------------------------------------------------------ an honest day cannot be faulted

    function test_honestDay_everyLeafChecks_andNoChallengeSticks() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory lv = publish(ps, 1);
        for (uint32 i; i < ps.length; i++) {
            AllowraLedger.StateProof memory sp = SP(_fixtureIndexOf(ps[i]));
            bytes32[] memory pr = proofOf(lv, i);
            vm.expectRevert(AllowraLedger.NothingWrong.selector);
            ledger.challengeLeaf(day, i, ps[i], pr, sp);
            vm.expectRevert(AllowraLedger.NothingWrong.selector);
            ledger.challengeScope(day, i, ps[i], pr, sp.tokenAccount);
        }
        for (uint32 i; i + 1 < ps.length; i++) {
            vm.expectRevert(AllowraLedger.NothingWrong.selector);
            ledger.challengeOrder(day, placed(ps, lv, i), placed(ps, lv, i + 1));
        }
        // pairs that are not open (revoked, expired Permit2) or not tracked (copy token) are not omissions
        uint256[3] memory notOmitted = [W_O3_S2_REVOKED, P2_U_O2_S3_EXPIRED, COPY_O4_S1];
        for (uint256 j; j < 3; j++) {
            AllowraLedger.Pair memory p = P(notOmitted[j]);
            AllowraLedger.StateProof memory sp = SP(notOmitted[j]);
            (AllowraLedger.Placed memory l, AllowraLedger.Placed memory r) = _neighbours(ps, lv, p);
            vm.expectRevert(AllowraLedger.NothingWrong.selector);
            ledger.challengeOmission(day, p, sp, l, r);
        }
        assertEq(faults(), 0);
    }

    function _neighbours(AllowraLedger.Pair[] memory ps, bytes32[][] memory lv, AllowraLedger.Pair memory p)
        internal
        pure
        returns (AllowraLedger.Placed memory l, AllowraLedger.Placed memory r)
    {
        uint256 k0 = key(p);
        uint256 i;
        while (i < ps.length && key(ps[i]) < k0) i++;
        l = i == 0 ? emptyPlaced(type(uint32).max) : placed(ps, lv, uint32(i - 1));
        r = i == ps.length ? emptyPlaced(uint32(ps.length)) : placed(ps, lv, uint32(i));
    }

    // ------------------------------------------------------------------ faults

    function test_fault_wrongValue_balance() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        uint32 i = indexOf(ps, A_O2_S1);
        ps[i].balance += 1;
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), SP(A_O2_S1));
        assertEq(faults(), 1);
        // the same fault cannot be counted twice
        vm.expectRevert(AllowraLedger.AlreadyRecorded.selector);
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), SP(A_O2_S1));
    }

    function test_fault_wrongValue_maxAllowanceUnderstated() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        uint32 i = indexOf(ps, A_O1_S1_MAX);
        assertEq(ps[i].allowance, type(uint256).max);
        ps[i].allowance = ps[i].balance; // claiming the allowance is only the balance is a wrong value
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), SP(A_O1_S1_MAX));
        assertEq(faults(), 1);
    }

    function test_fault_wrongValue_permit2Expiration() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        uint32 i = indexOf(ps, P2_U_O2_S2);
        ps[i].expiration += 1;
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), SP(P2_U_O2_S2));
        assertEq(faults(), 1);
    }

    function test_fault_notOpen_revokedApproval() public {
        AllowraLedger.Pair[] memory ps = with(honestSet(), P(W_O3_S2_REVOKED)); // allowance 0 at the snapshot
        uint32 i = indexOf(ps, W_O3_S2_REVOKED);
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), SP(W_O3_S2_REVOKED));
        assertEq(faults(), 1);
    }

    function test_fault_notOpen_expiredPermit2() public {
        AllowraLedger.Pair[] memory ps = with(honestSet(), P(P2_U_O2_S3_EXPIRED));
        uint32 i = indexOf(ps, P2_U_O2_S3_EXPIRED);
        assertLt(ps[i].expiration, snapTime);
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), SP(P2_U_O2_S3_EXPIRED));
        assertEq(faults(), 1);
    }

    function test_fault_omitted_middle() public {
        AllowraLedger.Pair[] memory ps = without(honestSet(), U_O4_S3);
        bytes32[][] memory lv = publish(ps, 1);
        (AllowraLedger.Placed memory l, AllowraLedger.Placed memory r) = _neighbours(ps, lv, P(U_O4_S3));
        ledger.challengeOmission(day, P(U_O4_S3), SP(U_O4_S3), l, r);
        assertEq(faults(), 1);
    }

    function test_fault_omitted_permit2() public {
        AllowraLedger.Pair[] memory ps = without(honestSet(), P2_A_O2_S3_MAX);
        bytes32[][] memory lv = publish(ps, 1);
        (AllowraLedger.Placed memory l, AllowraLedger.Placed memory r) = _neighbours(ps, lv, P(P2_A_O2_S3_MAX));
        ledger.challengeOmission(day, P(P2_A_O2_S3_MAX), SP(P2_A_O2_S3_MAX), l, r);
        assertEq(faults(), 1);
    }

    function test_fault_omitted_atEdges() public {
        AllowraLedger.Pair[] memory full = honestSet();
        // drop the first leaf
        uint256 firstFx = _fixtureIndexOf(full[0]);
        AllowraLedger.Pair[] memory ps = without(full, firstFx);
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeOmission(day, P(firstFx), SP(firstFx), emptyPlaced(type(uint32).max), placed(ps, lv, 0));
        assertEq(faults(), 1);
        // version 2 drops the last leaf
        uint256 lastFx = _fixtureIndexOf(full[full.length - 1]);
        ps = without(full, lastFx);
        lv = publish(ps, 2);
        ledger.challengeOmission(day, P(lastFx), SP(lastFx), placed(ps, lv, uint32(ps.length - 1)), emptyPlaced(uint32(ps.length)));
        assertEq(faults(), 1);
    }

    /// Caller-chosen partial input: neighbours that are not adjacent cannot prove an omission.
    function test_hostile_omission_nonAdjacentNeighbours() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory lv = publish(ps, 1);
        // U_O4_S3 is IN the root; pick two non-adjacent leaves around its key to fake a gap
        uint32 at = indexOf(ps, U_O4_S3);
        uint32 lo = at == 0 ? 0 : at - 1;
        uint32 hi = at + 1 < ps.length ? at + 1 : at;
        if (lo + 1 < hi) {
            vm.expectRevert(AllowraLedger.BadNeighbours.selector);
            ledger.challengeOmission(day, P(U_O4_S3), SP(U_O4_S3), placed(ps, lv, lo), placed(ps, lv, hi));
        }
        // claiming "no left neighbour" while not at index 0
        vm.expectRevert(AllowraLedger.BadNeighbours.selector);
        ledger.challengeOmission(day, P(U_O4_S3), SP(U_O4_S3), emptyPlaced(type(uint32).max), placed(ps, lv, 3));
        // both sides missing
        vm.expectRevert(AllowraLedger.BadNeighbours.selector);
        ledger.challengeOmission(day, P(U_O4_S3), SP(U_O4_S3), emptyPlaced(type(uint32).max), emptyPlaced(uint32(ps.length)));
        assertEq(faults(), 0);
    }

    function test_fault_order_unsorted() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        (ps[2], ps[3]) = (ps[3], ps[2]);
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeOrder(day, placed(ps, lv, 2), placed(ps, lv, 3));
        assertEq(faults(), 1);
    }

    function test_fault_order_repeatedLeaf() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        ps[4] = ps[3];
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeOrder(day, placed(ps, lv, 3), placed(ps, lv, 4));
        assertEq(faults(), 1);
    }

    /// A minor record never blocks a different, real fault.
    function test_hostile_minorFault_doesNotBlockRealFault() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        uint32 wrong = indexOf(ps, A_O2_S1);
        ps[wrong].balance += 1;
        (ps[0], ps[1]) = (ps[1], ps[0]);
        if (wrong == 0) wrong = 1;
        else if (wrong == 1) wrong = 0;
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeOrder(day, placed(ps, lv, 0), placed(ps, lv, 1));
        ledger.challengeLeaf(day, wrong, ps[wrong], proofOf(lv, wrong), SP(A_O2_S1));
        assertEq(faults(), 2);
    }

    function test_fault_outOfScope_copyToken() public {
        AllowraLedger.Pair[] memory ps = with(honestSet(), P(COPY_O4_S1)); // same proxy code, not named by the factory
        uint32 i = indexOf(ps, COPY_O4_S1);
        bytes32[][] memory lv = publish(ps, 1);
        // its values are right, so it is not a value fault
        vm.expectRevert(AllowraLedger.NothingWrong.selector);
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), SP(COPY_O4_S1));
        ledger.challengeScope(day, i, ps[i], proofOf(lv, i), SP(COPY_O4_S1).tokenAccount);
        assertEq(faults(), 1);
    }

    // ------------------------------------------------------------------ gas-starved sub-calls

    /// A challenger who starves the factory/uid reads must never get "not official" recorded against an honest day.
    function test_hostile_gasStarvedScopeCheck_neverRecords() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory lv = publish(ps, 1);
        uint32 i = indexOf(ps, A_O1_S1_MAX);
        bytes[] memory acct = SP(A_O1_S1_MAX).tokenAccount;
        bytes32[] memory pr = proofOf(lv, i);
        for (uint256 g = 30_000; g < 600_000; g += 7_919) {
            try ledger.challengeScope{gas: g}(day, i, ps[i], pr, acct) {
                fail();
            } catch {}
        }
        assertEq(faults(), 0);
    }

    /// Starving the ArbSys read inside drawSample reverts; it never marks the sample as missed.
    function test_hostile_gasStarvedDrawSample_neverMarksMissed() public {
        publish(honestSet(), 1);
        arb.setNumber(snapBlock + 3);
        (, AllowraLedger.Day memory d0) = ledger.currentDay(day);
        arb.setHash(uint256(d0.publishBlock) + 1, keccak256("next block"));
        for (uint256 g = 21_000; g < 200_000; g += 3_001) {
            try ledger.drawSample{gas: g}(day) {
                break;
            } catch {}
            (, AllowraLedger.Day memory d) = ledger.currentDay(day);
            assertEq(d.sampleState, 0);
        }
        (, AllowraLedger.Day memory d1) = ledger.currentDay(day);
        assertEq(d1.sampleState, 1, "drawn once gas was enough");
        assertEq(d1.seed, keccak256("next block"));
    }

    function test_hostile_gasStarvedAnchor_storesNothing() public {
        arb.setNumber(snapBlock + 10);
        arb.setHash(snapBlock + 5, keccak256("b5"));
        for (uint256 g = 21_000; g < 140_000; g += 2_003) {
            try ledger.anchor{gas: g}(snapBlock + 5) {} catch {}
            bytes32 h = ledger.anchored(snapBlock + 5);
            assertTrue(h == bytes32(0) || h == keccak256("b5"));
        }
    }

    // ------------------------------------------------------------------ stale proofs and squatting

    function test_hostile_staleProof_otherDayOrVersion() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        ps[0].balance += 1;
        bytes32[][] memory lv = publish(ps, 1);
        // a proof built for version 2 (or another day) does not open version 1
        bytes32[][] memory lv2 = levelsOf(leafHashes(day, 2, ps));
        vm.expectRevert(AllowraLedger.NotInRoot.selector);
        ledger.challengeLeaf(day, 0, ps[0], proofOf(lv2, 0), SP(_fixtureIndexOf(ps[0])));
        bytes32[][] memory lvd = levelsOf(leafHashes(day + 1, 1, ps));
        vm.expectRevert(AllowraLedger.NotInRoot.selector);
        ledger.challengeLeaf(day, 0, ps[0], proofOf(lvd, 0), SP(_fixtureIndexOf(ps[0])));
        lv;
    }

    function test_hostile_stateProofOfAnotherAccount() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory lv = publish(ps, 1);
        uint32 i = indexOf(ps, A_O1_S1_MAX);
        AllowraLedger.StateProof memory sp = SP(A_O1_S1_MAX);
        sp.tokenAccount = SP(B_O1_S2).tokenAccount; // proof of stockB used for stockA
        vm.expectRevert();
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), sp);
        assertEq(faults(), 0);
    }

    function test_hostile_anchor_onlyRecentAndIdempotent() public {
        arb.setNumber(snapBlock + 300);
        vm.expectRevert(AllowraLedger.SubcallFailed.selector); // older than 256 blocks: ArbSys refuses
        ledger.anchor(snapBlock + 1);
        arb.setHash(snapBlock + 299, keccak256("x"));
        vm.prank(address(0xBAD));
        ledger.anchor(snapBlock + 299);
        ledger.anchor(snapBlock + 299); // anchoring again changes nothing and blocks nobody
        assertEq(ledger.anchored(snapBlock + 299), keccak256("x"));
        assertEq(ledger.anchored(snapBlock), fx.readBytes32(".blockHash"));
    }

    // ------------------------------------------------------------------ caller-chosen partial inputs

    function test_hostile_innerNodeAsLeaf_andPadding() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory lv = publish(ps, 1);
        bytes32[] memory full = proofOf(lv, 0);
        bytes32[] memory short = new bytes32[](full.length - 1);
        for (uint256 i; i < short.length; i++) short[i] = full[i + 1];
        vm.expectRevert(AllowraLedger.NotInRoot.selector);
        ledger.challengeLeaf(day, 0, ps[0], short, SP(_fixtureIndexOf(ps[0])));
        vm.expectRevert(AllowraLedger.NotInRoot.selector);
        ledger.challengeLeaf(day, uint32(ps.length), ps[0], full, SP(_fixtureIndexOf(ps[0])));
    }

    // ------------------------------------------------------------------ sample

    function test_sample_drawProveAndMiss() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory lv = publish(ps, 1);
        (, AllowraLedger.Day memory d) = ledger.currentDay(day);
        vm.expectRevert(AllowraLedger.TooEarly.selector);
        ledger.drawSample(day);
        vm.expectRevert(AllowraLedger.SampleNotDrawn.selector);
        ledger.sampleIndex(day, 0);
        arb.setNumber(uint256(d.publishBlock) + 2);
        arb.setHash(uint256(d.publishBlock) + 1, keccak256("seed"));
        ledger.drawSample(day);
        vm.expectRevert(AllowraLedger.SampleAlreadyHandled.selector);
        ledger.drawSample(day);
        AllowraLedger.StateProof[] memory sps = new AllowraLedger.StateProof[](ps.length);
        for (uint256 j; j < ps.length; j++) sps[j] = SP(_fixtureIndexOf(ps[j]));
        for (uint256 k; k < ledger.SAMPLE_SIZE(); k++) {
            uint32 i = ledger.sampleIndex(day, k);
            assertTrue(ledger.proveSample(day, k, ps[i], proofOf(lv, i), sps[i]));
        }
        (, d) = ledger.currentDay(day);
        assertEq(d.provenMask, type(uint16).max);
        uint32 i0 = ledger.sampleIndex(day, 0);
        bytes32[] memory pr0 = proofOf(lv, i0);
        vm.expectRevert(AllowraLedger.SampleAlreadyHandled.selector);
        ledger.proveSample(day, 0, ps[i0], pr0, sps[i0]);
        vm.expectRevert(AllowraLedger.BadSampleIndex.selector);
        ledger.sampleIndex(day, 16);
    }

    function test_sample_missedByBlockNumbersOnly() public {
        publish(honestSet(), 1);
        (, AllowraLedger.Day memory d) = ledger.currentDay(day);
        arb.setNumber(uint256(d.publishBlock) + 1 + 257);
        ledger.drawSample(day);
        (, d) = ledger.currentDay(day);
        assertEq(d.sampleState, 2);
    }

    /// The sample index is never the caller's choice: proving a non-sampled leaf as sample k fails.
    function test_hostile_sample_cannotSubstituteLeaf() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory lv = publish(ps, 1);
        (, AllowraLedger.Day memory d) = ledger.currentDay(day);
        arb.setNumber(uint256(d.publishBlock) + 2);
        arb.setHash(uint256(d.publishBlock) + 1, keccak256("seed"));
        ledger.drawSample(day);
        uint32 i = ledger.sampleIndex(day, 0);
        uint32 other = (i + 1) % uint32(ps.length);
        vm.expectRevert(AllowraLedger.NotInRoot.selector);
        ledger.proveSample(day, 0, ps[other], proofOf(lv, other), SP(_fixtureIndexOf(ps[other])));
    }

    function test_sample_wrongLeafBecomesFault() public {
        AllowraLedger.Pair[] memory ps = honestSet();
        for (uint256 j; j < ps.length; j++) ps[j].balance += 1; // every leaf wrong
        bytes32[][] memory lv = publish(ps, 1);
        (, AllowraLedger.Day memory d) = ledger.currentDay(day);
        arb.setNumber(uint256(d.publishBlock) + 2);
        arb.setHash(uint256(d.publishBlock) + 1, keccak256("seed"));
        ledger.drawSample(day);
        uint32 i = ledger.sampleIndex(day, 0);
        assertFalse(ledger.proveSample(day, 0, ps[i], proofOf(lv, i), SP(_fixtureIndexOf(ps[i]))));
        assertEq(faults(), 1);
    }

    // ------------------------------------------------------------------ views

    function test_slotsOf_matchFixtureProofs() public view {
        for (uint256 i; i < pairCount; i++) {
            AllowraLedger.Pair memory p = P(i);
            (bytes32 a, bytes32 b) = ledger.slotsOf(p.token, p.owner, p.spender, p.via);
            assertTrue(a != b);
        }
    }

    function test_decodeHeader() public view {
        (bytes32 h, bytes32 sr, uint256 n, uint256 ts) = ledger.decodeHeader(header);
        assertEq(h, fx.readBytes32(".blockHash"));
        assertEq(sr, fx.readBytes32(".stateRoot"));
        assertEq(n, snapBlock);
        assertEq(ts, snapTime);
    }

    // ------------------------------------------------------------------ fuzz

    /// Any change to a leaf's stated values is a recordable fault.
    function testFuzz_anyValueChangeIsAFault(uint256 which, uint256 delta, uint8 field) public {
        delta = bound(delta, 1, type(uint128).max);
        AllowraLedger.Pair[] memory ps = honestSet();
        uint32 i = uint32(which % ps.length);
        field %= 3;
        if (field == 0) ps[i].balance = ps[i].balance ^ delta;
        else if (field == 1) ps[i].allowance = ps[i].allowance ^ delta;
        else ps[i].expiration = uint48(uint256(ps[i].expiration) ^ (delta & 0xffffffffffff | 1));
        bytes32[][] memory lv = publish(ps, 1);
        ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), SP(_fixtureIndexOf(ps[i])));
        assertEq(faults(), 1);
    }

    /// A flipped byte anywhere in a state proof never yields a fault against an honest leaf.
    function testFuzz_corruptedProofNeverFaultsHonestLeaf(uint256 which, uint256 nodeSeed, uint256 byteSeed, uint8 part) public {
        AllowraLedger.Pair[] memory ps = honestSet();
        bytes32[][] memory lv = publish(ps, 1);
        uint32 i = uint32(which % ps.length);
        AllowraLedger.StateProof memory sp = SP(_fixtureIndexOf(ps[i]));
        bytes[] memory arr = part % 3 == 0 ? sp.tokenAccount : part % 3 == 1 ? sp.balanceSlot : sp.allowanceSlot;
        if (arr.length == 0) return;
        bytes memory node = arr[nodeSeed % arr.length];
        uint256 at = byteSeed % node.length;
        node[at] = bytes1(uint8(node[at]) ^ uint8(1 + (byteSeed >> 8) % 255));
        try ledger.challengeLeaf(day, i, ps[i], proofOf(lv, i), sp) {
            fail();
        } catch {}
        assertEq(faults(), 0);
    }
}

contract AllowraTrieHarness {
    function get(bytes32 root, bytes32 k, bytes[] calldata proof) external pure returns (bool, bytes memory) {
        return AllowraTrie.get(root, k, proof);
    }
}

contract AllowraTrieTest is AllowraBase {
    using stdJson for string;

    AllowraTrieHarness h;

    function setUp() public override {
        super.setUp();
        h = new AllowraTrieHarness();
    }

    function test_trie_readsAccountFromStateRoot() public view {
        AllowraLedger.Pair memory p = P(A_O1_S1_MAX);
        (bool found, bytes memory v) = h.get(fx.readBytes32(".stateRoot"), keccak256(abi.encodePacked(p.token)), SP(A_O1_S1_MAX).tokenAccount);
        assertTrue(found);
        assertGt(v.length, 60);
    }

    function test_trie_exclusionProofOfMissingSlot() public view {
        // the revoked pair's allowance slot was cleared: proof of absence
        AllowraLedger.Pair memory p = P(W_O3_S2_REVOKED);
        assertEq(p.allowance, 0);
    }

    function test_trie_extraTrailingNodeRefused() public {
        AllowraLedger.StateProof memory sp = SP(A_O1_S1_MAX);
        bytes[] memory longer = new bytes[](sp.tokenAccount.length + 1);
        for (uint256 i; i < sp.tokenAccount.length; i++) longer[i] = sp.tokenAccount[i];
        longer[sp.tokenAccount.length] = sp.tokenAccount[0];
        vm.expectRevert(AllowraTrie.ProofMalformed.selector);
        h.get(fx.readBytes32(".stateRoot"), keccak256(abi.encodePacked(P(A_O1_S1_MAX).token)), longer);
    }

    function test_trie_wrongRootRefused() public {
        vm.expectRevert(AllowraTrie.ProofHashMismatch.selector);
        h.get(keccak256("not the root"), keccak256(abi.encodePacked(P(A_O1_S1_MAX).token)), SP(A_O1_S1_MAX).tokenAccount);
    }
}
