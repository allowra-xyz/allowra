// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {AllowraTrie} from "./AllowraTrie.sol";

interface IAllowraArbSys {
    function arbBlockNumber() external view returns (uint256);
    function arbBlockHash(uint256 arbBlockNum) external view returns (bytes32);
}

/// @title AllowraLedger
/// @notice Daily ledger of open token approvals on Robinhood Chain, counted spender by spender.
///
/// Each day the publisher commits a Merkle root over every open approval pair of the tracked tokens (official Robinhood stock
/// tokens, WETH, USDG) at one snapshot block. Every leaf states (token, owner, spender, via, allowance, expiration, balance).
/// The snapshot block's hash is taken from the chain itself (ArbSys.arbBlockHash, only for the last 256 blocks), and the
/// block header is decoded here, so the day stores the chain's own state root. From then on, anyone can check any leaf
/// against that state root with an `eth_getProof` storage proof, and anyone can record a fault on chain when the publisher:
///   - stated a value that differs from the chain's state at the snapshot (WRONG_VALUE),
///   - included a pair that was not open at the snapshot (NOT_OPEN),
///   - left out a pair that was open (OMITTED, proven with the two neighbouring leaves of the sorted list),
///   - broke the strict key order that makes omission provable (ORDER),
///   - included a token that is outside the tracked set (OUT_OF_SCOPE).
/// After each publication a random sample of leaves is drawn from the hash of the block after the publication, which the
/// publisher cannot know when it commits; sampled leaves can be proven by anyone.
///
/// Powers: the publisher (fixed at deploy, cannot be changed) can publish a day, and can publish a new version of a day only
/// after a fault was recorded against the current version. Nobody can edit or delete a publication or a fault. There is no
/// owner, no pause, no upgrade, no fee and no funds. A day without faults is not a safety guarantee: it only means nobody
/// proved one.
contract AllowraLedger {
    using AllowraTrie for bytes;

    // ------------------------------------------------------------------ types

    /// @notice One open approval. via 0 = ERC-20 approve(spender); via 1 = Permit2 allowance (the owner's ERC-20 allowance to
    ///         Permit2 itself is a separate via-0 leaf). expiration is 0 for via 0.
    struct Pair {
        address token;
        address owner;
        address spender;
        uint8 via;
        uint256 allowance;
        uint48 expiration;
        uint256 balance;
    }

    /// @notice eth_getProof output for one pair at the snapshot block.
    struct StateProof {
        bytes[] tokenAccount; // account proof of the token
        bytes[] permit2Account; // account proof of Permit2 (via 1 only, else empty)
        bytes[] allowanceSlot; // storage proof of the allowance slot (token storage for via 0, Permit2 storage for via 1)
        bytes[] balanceSlot; // storage proof of the owner's balance slot in the token
    }

    /// @notice A leaf with its position, for neighbour and order proofs.
    struct Placed {
        uint32 index;
        Pair pair;
        bytes32[] proof;
    }

    /// @notice Storage layout of one token family: balances[owner] at keccak(owner . balanceBase), allowances[owner][spender]
    ///         at keccak(spender . keccak(owner . allowanceBase)).
    struct Layout {
        bytes32 balanceBase;
        bytes32 allowanceBase;
    }

    struct SpenderTotal {
        address spender;
        uint32 wallets;
        uint32 pairs;
        uint128 usdE8; // dollars that could be pulled now, 8 decimals, from Chainlink feeds (tokens without a feed count 0)
    }

    struct Day {
        bytes32 root;
        bytes32 stateRoot;
        bytes32 fileSha256;
        bytes32 seed;
        uint64 snapshotBlock;
        uint64 snapshotTime;
        uint64 publishBlock; // L2 block number of the publication
        uint32 leafCount;
        uint32 faults;
        uint16 provenMask; // bit k set = sample k proven
        uint8 sampleState; // 0 not drawn, 1 drawn, 2 missed (nobody drew it within 256 blocks)
    }

    enum Fault {
        WRONG_VALUE,
        NOT_OPEN,
        OMITTED,
        ORDER,
        OUT_OF_SCOPE
    }

    // ------------------------------------------------------------------ constants and immutables

    IAllowraArbSys internal constant ARBSYS = IAllowraArbSys(address(0x64));
    uint256 public constant SAMPLE_SIZE = 16;
    uint256 public constant MAX_LEAVES = 1 << 24;
    uint256 public constant MAX_TOP = 32;
    /// @notice A day can be republished after a fault at most twice (a publisher that plants its own fault to redraw the
    ///         sample gets two extra draws, all of them visible).
    uint32 public constant MAX_VERSIONS = 3;
    /// @dev Gas forwarded to every external read; the caller must leave enough that the callee really receives it.
    uint256 public constant SUBCALL_GAS = 120_000;

    address public immutable publisher;
    address public immutable permit2;
    address public immutable weth;
    address public immutable usdg;
    address public immutable stockFactory;
    bytes32 public immutable stockProxyCodehash;
    bytes32 public immutable permit2AllowanceBase;
    bytes32 internal immutable stockBalanceBase;
    bytes32 internal immutable stockAllowanceBase;
    bytes32 internal immutable wethBalanceBase;
    bytes32 internal immutable wethAllowanceBase;
    bytes32 internal immutable usdgBalanceBase;
    bytes32 internal immutable usdgAllowanceBase;

    // ------------------------------------------------------------------ state

    /// @notice L2 block number => block hash, written only from ArbSys.arbBlockHash.
    mapping(uint256 => bytes32) public anchored;
    /// @notice day (UTC day index) => current version (0 = never published).
    mapping(uint32 => uint32) public versionOf;
    mapping(uint32 => mapping(uint32 => Day)) internal _days;
    /// @notice fault id => recorded (one record per exact fault; different faults never block each other).
    mapping(bytes32 => bool) public faultRecorded;
    uint32[] internal _publishedDays;

    // ------------------------------------------------------------------ events and errors

    event Anchored(uint256 indexed blockNumber, bytes32 blockHash, address indexed by);
    event DayPublished(
        uint32 indexed day,
        uint32 version,
        uint64 snapshotBlock,
        bytes32 root,
        bytes32 stateRoot,
        uint32 leafCount,
        bytes32 fileSha256,
        uint128 totalUsdE8,
        uint32 wallets,
        uint32 spenders
    );
    event SpenderTotals(uint32 indexed day, uint32 version, SpenderTotal[] top);
    event SampleDrawn(uint32 indexed day, uint32 version, bytes32 seed);
    event SampleMissed(uint32 indexed day, uint32 version);
    event SampleProven(uint32 indexed day, uint32 version, uint256 k, uint32 index, address indexed by);
    event FaultRecorded(uint32 indexed day, uint32 version, Fault indexed kind, bytes32 id, address indexed by);

    error NotPublisher();
    error SubcallFailed();
    error NotEnoughGas();
    error NotAnchored();
    error HeaderMismatch();
    error WrongDay();
    error AlreadyPublished();
    error BadCounts();
    error NoSuchDay();
    error TooEarly();
    error SampleNotDrawn();
    error SampleAlreadyHandled();
    error BadSampleIndex();
    error NotInRoot();
    error NothingWrong();
    error AlreadyRecorded();
    error BadNeighbours();
    error BadVia();

    constructor(
        address publisher_,
        address permit2_,
        address weth_,
        address usdg_,
        address stockFactory_,
        bytes32 stockProxyCodehash_,
        Layout memory stock,
        Layout memory weth9,
        Layout memory usdgLayout,
        bytes32 permit2AllowanceBase_
    ) {
        publisher = publisher_;
        permit2 = permit2_;
        weth = weth_;
        usdg = usdg_;
        stockFactory = stockFactory_;
        stockProxyCodehash = stockProxyCodehash_;
        stockBalanceBase = stock.balanceBase;
        stockAllowanceBase = stock.allowanceBase;
        wethBalanceBase = weth9.balanceBase;
        wethAllowanceBase = weth9.allowanceBase;
        usdgBalanceBase = usdgLayout.balanceBase;
        usdgAllowanceBase = usdgLayout.allowanceBase;
        permit2AllowanceBase = permit2AllowanceBase_;
    }

    // ------------------------------------------------------------------ anchoring

    /// @notice Stores the hash of a recent L2 block (one of the last 256), read from ArbSys. Anyone may call; a block can be
    ///         anchored any number of times and always gets the chain's own hash, so there is nothing to squat.
    function anchor(uint256 blockNumber) public returns (bytes32 h) {
        h = _arbBlockHash(blockNumber);
        if (h == bytes32(0)) revert SubcallFailed();
        if (anchored[blockNumber] == bytes32(0)) {
            anchored[blockNumber] = h;
            emit Anchored(blockNumber, h, msg.sender);
        }
    }

    /// @notice Anchors the previous L2 block.
    function anchorLatest() external returns (uint256 blockNumber, bytes32 h) {
        blockNumber = _arbBlockNumber() - 1;
        h = anchor(blockNumber);
    }

    // ------------------------------------------------------------------ publishing

    /// @notice Publishes one day's root. `header` is the RLP block header of the snapshot block; its hash must have been
    ///         anchored, and its timestamp must fall on `day` (UTC). A day can be published again only after a fault was
    ///         recorded against its current version.
    function publishDay(
        uint32 day,
        bytes calldata header,
        bytes32 root,
        uint32 leafCount,
        bytes32 fileSha256,
        uint128 totalUsdE8,
        uint32 wallets,
        uint32 spenders,
        SpenderTotal[] calldata top
    ) external {
        if (msg.sender != publisher) revert NotPublisher();
        (bytes32 hash, bytes32 stateRoot, uint256 number, uint256 timestamp) = decodeHeader(header);
        if (anchored[number] == bytes32(0)) revert NotAnchored();
        if (anchored[number] != hash) revert HeaderMismatch();
        if (timestamp / 1 days != day) revert WrongDay();
        if (leafCount == 0 || leafCount > MAX_LEAVES || top.length > MAX_TOP || root == bytes32(0)) revert BadCounts();

        uint32 v = versionOf[day];
        if (v != 0) {
            if (_days[day][v].faults == 0 || v >= MAX_VERSIONS) revert AlreadyPublished();
        } else {
            _publishedDays.push(day);
        }
        v += 1;
        versionOf[day] = v;
        Day storage d = _days[day][v];
        d.root = root;
        d.stateRoot = stateRoot;
        d.fileSha256 = fileSha256;
        d.snapshotBlock = uint64(number);
        d.snapshotTime = uint64(timestamp);
        d.publishBlock = uint64(_arbBlockNumber());
        d.leafCount = leafCount;
        emit DayPublished(day, v, uint64(number), root, stateRoot, leafCount, fileSha256, totalUsdE8, wallets, spenders);
        emit SpenderTotals(day, v, top);
    }

    /// @notice Draws the sample of the current version from the hash of the block right after the publication. Anyone may
    ///         call. Whether the window (256 blocks) has passed is decided by block numbers alone, never by a failed call.
    function drawSample(uint32 day) external {
        uint32 v = versionOf[day];
        if (v == 0) revert NoSuchDay();
        Day storage d = _days[day][v];
        if (d.sampleState != 0) revert SampleAlreadyHandled();
        uint256 target = uint256(d.publishBlock) + 1;
        uint256 cur = _arbBlockNumber();
        if (cur <= target) revert TooEarly();
        if (cur - target > 256) {
            d.sampleState = 2;
            emit SampleMissed(day, v);
            return;
        }
        bytes32 seed = _arbBlockHash(target);
        if (seed == bytes32(0)) revert SubcallFailed();
        d.seed = seed;
        d.sampleState = 1;
        emit SampleDrawn(day, v, seed);
    }

    /// @notice Leaf index of sample k of the current version (the caller never chooses it).
    function sampleIndex(uint32 day, uint256 k) public view returns (uint32) {
        Day storage d = _days[day][versionOf[day]];
        if (d.sampleState != 1) revert SampleNotDrawn();
        if (k >= SAMPLE_SIZE) revert BadSampleIndex();
        return uint32(uint256(keccak256(abi.encode(d.seed, k))) % d.leafCount);
    }

    /// @notice Proves sample k against the snapshot state. If the chain disagrees with the leaf, a fault is recorded instead.
    function proveSample(uint32 day, uint256 k, Pair calldata pair, bytes32[] calldata proof, StateProof calldata sp)
        external
        returns (bool proven)
    {
        uint32 v = versionOf[day];
        uint32 index = sampleIndex(day, k);
        Day storage d = _days[day][v];
        _requireLeaf(day, v, d, index, pair, proof);
        Fault f;
        bool bad;
        (bad, f) = _leafProblem(d, pair, sp);
        if (bad) {
            _record(day, v, d, f, keccak256(abi.encode(f, day, v, index)));
            return false;
        }
        if (d.provenMask & uint16(1 << k) != 0) revert SampleAlreadyHandled();
        d.provenMask |= uint16(1 << k);
        emit SampleProven(day, v, k, index, msg.sender);
        return true;
    }

    // ------------------------------------------------------------------ faults

    /// @notice Records WRONG_VALUE or NOT_OPEN for any leaf, proven against the snapshot state root.
    function challengeLeaf(uint32 day, uint32 index, Pair calldata pair, bytes32[] calldata proof, StateProof calldata sp)
        external
    {
        uint32 v = versionOf[day];
        Day storage d = _day(day, v);
        _requireLeaf(day, v, d, index, pair, proof);
        (bool bad, Fault f) = _leafProblem(d, pair, sp);
        if (!bad) revert NothingWrong();
        _record(day, v, d, f, keccak256(abi.encode(f, day, v, index)));
    }

    /// @notice Records OMITTED: `pair` (token, owner, spender, via; its value fields are ignored) was open at the snapshot,
    ///         its token is tracked, and its key falls strictly between two adjacent leaves (or before the first / after the
    ///         last). Use index type(uint32).max for a missing left neighbour and leafCount for a missing right one.
    function challengeOmission(uint32 day, Pair calldata pair, StateProof calldata sp, Placed calldata left, Placed calldata right)
        external
    {
        uint32 v = versionOf[day];
        Day storage d = _day(day, v);
        if (pair.via > 1) revert BadVia();
        (uint256 allowance, uint48 expiration,, bytes32 codeHash) = _readState(d, pair, sp);
        if (!_open(d, pair.via, allowance, expiration)) revert NothingWrong();
        if (!_inScope(pair.token, codeHash)) revert NothingWrong();

        uint256 key = keyOf(pair);
        bool hasLeft = left.index != type(uint32).max;
        bool hasRight = right.index != d.leafCount;
        if (!hasLeft && !hasRight) revert BadNeighbours();
        if (hasLeft) {
            _requireLeaf(day, v, d, left.index, left.pair, left.proof);
            if (keyOf(left.pair) >= key) revert BadNeighbours();
        } else if (right.index != 0) revert BadNeighbours();
        if (hasRight) {
            _requireLeaf(day, v, d, right.index, right.pair, right.proof);
            if (keyOf(right.pair) <= key) revert BadNeighbours();
        } else if (left.index != d.leafCount - 1) revert BadNeighbours();
        if (hasLeft && hasRight && uint256(left.index) + 1 != right.index) revert BadNeighbours();

        _record(day, v, d, Fault.OMITTED, keccak256(abi.encode(Fault.OMITTED, day, v, key)));
    }

    /// @notice Records ORDER: two adjacent leaves whose keys are not strictly increasing (this also catches repeats).
    function challengeOrder(uint32 day, Placed calldata a, Placed calldata b) external {
        uint32 v = versionOf[day];
        Day storage d = _day(day, v);
        if (uint256(a.index) + 1 != b.index) revert BadNeighbours();
        _requireLeaf(day, v, d, a.index, a.pair, a.proof);
        _requireLeaf(day, v, d, b.index, b.pair, b.proof);
        if (keyOf(a.pair) < keyOf(b.pair)) revert NothingWrong();
        _record(day, v, d, Fault.ORDER, keccak256(abi.encode(Fault.ORDER, day, v, a.index)));
    }

    /// @notice Records OUT_OF_SCOPE: a leaf whose token is not WETH, USDG or an official stock token. `tokenAccount` is the
    ///         token's account proof at the snapshot. The factory is asked live, with gas the callee is guaranteed to get, so
    ///         a starved call reverts here instead of reading as "not official".
    function challengeScope(uint32 day, uint32 index, Pair calldata pair, bytes32[] calldata proof, bytes[] calldata tokenAccount)
        external
    {
        uint32 v = versionOf[day];
        Day storage d = _day(day, v);
        _requireLeaf(day, v, d, index, pair, proof);
        (,, bytes32 codeHash) = AllowraTrie.account(d.stateRoot, pair.token, tokenAccount);
        if (_inScope(pair.token, codeHash)) revert NothingWrong();
        _record(day, v, d, Fault.OUT_OF_SCOPE, keccak256(abi.encode(Fault.OUT_OF_SCOPE, day, v, index)));
    }

    // ------------------------------------------------------------------ views

    function keyOf(Pair calldata p) public pure returns (uint256) {
        return uint256(keccak256(abi.encodePacked(p.token, p.owner, p.spender, p.via)));
    }

    function leafHash(uint32 day, uint32 version, Pair calldata p) public pure returns (bytes32) {
        return keccak256(
            bytes.concat(
                keccak256(abi.encode(day, version, p.token, p.owner, p.spender, p.via, p.allowance, p.expiration, p.balance))
            )
        );
    }

    function getDay(uint32 day, uint32 version) external view returns (Day memory) {
        return _days[day][version];
    }

    function currentDay(uint32 day) external view returns (uint32 version, Day memory d) {
        version = versionOf[day];
        d = _days[day][version];
    }

    function publishedDays() external view returns (uint32[] memory) {
        return _publishedDays;
    }

    function publishedCount() external view returns (uint256) {
        return _publishedDays.length;
    }

    /// @notice Storage slot keys this ledger checks for a pair (the same ones a prover asks eth_getProof for).
    function slotsOf(address token, address owner, address spender, uint8 via)
        public
        view
        returns (bytes32 allowanceSlot, bytes32 balanceSlot)
    {
        (bytes32 bb, bytes32 ab) = _layout(token);
        balanceSlot = keccak256(abi.encode(owner, bb));
        if (via == 0) {
            allowanceSlot = keccak256(abi.encode(spender, keccak256(abi.encode(owner, ab))));
        } else {
            allowanceSlot =
                keccak256(abi.encode(spender, keccak256(abi.encode(token, keccak256(abi.encode(owner, permit2AllowanceBase))))));
        }
    }

    /// @notice RLP block header -> (hash, stateRoot, number, timestamp).
    function decodeHeader(bytes calldata header)
        public
        pure
        returns (bytes32 hash, bytes32 stateRoot, uint256 number, uint256 timestamp)
    {
        bytes memory h = header;
        hash = keccak256(h);
        AllowraTrie.Item[] memory f = AllowraTrie.readList(AllowraTrie.toItem(h));
        if (f.length < 15) revert HeaderMismatch();
        stateRoot = AllowraTrie.readBytes32(f[3]);
        number = AllowraTrie.readUint(f[8]);
        timestamp = AllowraTrie.readUint(f[11]);
    }

    // ------------------------------------------------------------------ internals

    function _day(uint32 day, uint32 v) internal view returns (Day storage d) {
        if (v == 0) revert NoSuchDay();
        d = _days[day][v];
    }

    function _layout(address token) internal view returns (bytes32, bytes32) {
        if (token == weth) return (wethBalanceBase, wethAllowanceBase);
        if (token == usdg) return (usdgBalanceBase, usdgAllowanceBase);
        return (stockBalanceBase, stockAllowanceBase);
    }

    /// @dev Positional Merkle proof: exactly ceil(log2(leafCount)) siblings, index below leafCount. A shorter proof (an
    ///      inner node passed as a leaf) or a padding position is refused.
    function _requireLeaf(uint32 day, uint32 v, Day storage d, uint32 index, Pair calldata pair, bytes32[] calldata proof)
        internal
        view
    {
        if (index >= d.leafCount) revert NotInRoot();
        uint256 depth;
        while ((uint256(1) << depth) < d.leafCount) depth++;
        if (proof.length != depth) revert NotInRoot();
        bytes32 h = leafHash(day, v, pair);
        uint256 idx = index;
        for (uint256 i; i < depth; i++) {
            h = idx & 1 == 1 ? keccak256(abi.encodePacked(proof[i], h)) : keccak256(abi.encodePacked(h, proof[i]));
            idx >>= 1;
        }
        if (h != d.root) revert NotInRoot();
    }

    function _readState(Day storage d, Pair calldata pair, StateProof calldata sp)
        internal
        view
        returns (uint256 allowance, uint48 expiration, uint256 balance, bytes32 codeHash)
    {
        if (pair.via > 1) revert BadVia();
        (bytes32 allowanceSlot, bytes32 balanceSlot) = slotsOf(pair.token, pair.owner, pair.spender, pair.via);
        (, bytes32 tokenStorage, bytes32 ch) = AllowraTrie.account(d.stateRoot, pair.token, sp.tokenAccount);
        codeHash = ch;
        balance = AllowraTrie.slot(tokenStorage, balanceSlot, sp.balanceSlot);
        if (pair.via == 0) {
            allowance = AllowraTrie.slot(tokenStorage, allowanceSlot, sp.allowanceSlot);
        } else {
            (, bytes32 p2Storage,) = AllowraTrie.account(d.stateRoot, permit2, sp.permit2Account);
            uint256 packed = AllowraTrie.slot(p2Storage, allowanceSlot, sp.allowanceSlot);
            allowance = uint160(packed);
            expiration = uint48(packed >> 160);
        }
    }

    function _open(Day storage d, uint8 via, uint256 allowance, uint48 expiration) internal view returns (bool) {
        if (allowance == 0) return false;
        if (via == 1 && expiration < d.snapshotTime) return false;
        return true;
    }

    function _leafProblem(Day storage d, Pair calldata pair, StateProof calldata sp) internal view returns (bool, Fault) {
        if (pair.via > 1 || (pair.via == 0 && pair.expiration != 0)) return (true, Fault.NOT_OPEN);
        (uint256 allowance, uint48 expiration, uint256 balance,) = _readState(d, pair, sp);
        if (allowance != pair.allowance || expiration != pair.expiration || balance != pair.balance) {
            return (true, Fault.WRONG_VALUE);
        }
        if (!_open(d, pair.via, allowance, expiration)) return (true, Fault.NOT_OPEN);
        return (false, Fault.WRONG_VALUE);
    }

    /// @dev Tracked set: WETH, USDG, and official stock tokens (Robinhood's proxy code at the snapshot AND named by the
    ///      factory for its uid now; the factory never forgets a deployed token).
    function _inScope(address token, bytes32 codeHashAtSnapshot) internal view returns (bool) {
        if (token == weth || token == usdg) return true;
        if (codeHashAtSnapshot != stockProxyCodehash) return false;
        (bool ok, bytes32 uid) = _read(token, abi.encodeWithSelector(bytes4(0xf514ce36))); // uid()
        if (!ok) return false;
        (bool ok2, bytes32 named) = _read(stockFactory, abi.encodeWithSelector(bytes4(0x97bb3ce9), uid)); // tokenAddress(bytes32)
        if (!ok2) return false;
        return address(uint160(uint256(named))) == token && uint256(named) >> 160 == 0;
    }

    /// @dev Static call that is guaranteed SUBCALL_GAS (reverts NotEnoughGas otherwise), copies at most 32 bytes back.
    ///      A failure with that much gas is the callee's own answer, never a starved call.
    function _read(address target, bytes memory data) internal view returns (bool ok, bytes32 word) {
        if (gasleft() < SUBCALL_GAS + SUBCALL_GAS / 63 + 10_000) revert NotEnoughGas();
        uint256 g = SUBCALL_GAS;
        uint256 rsize;
        assembly {
            ok := staticcall(g, target, add(data, 32), mload(data), 0, 0)
            rsize := returndatasize()
            if and(ok, gt(rsize, 31)) {
                returndatacopy(0, 0, 32)
                word := mload(0)
            }
        }
        if (ok && rsize < 32) ok = false;
    }

    function _arbBlockNumber() internal view returns (uint256 n) {
        (bool ok, bytes32 w) = _read(address(ARBSYS), abi.encodeWithSelector(IAllowraArbSys.arbBlockNumber.selector));
        if (!ok) revert SubcallFailed();
        n = uint256(w);
    }

    function _arbBlockHash(uint256 n) internal view returns (bytes32 h) {
        (bool ok, bytes32 w) = _read(address(ARBSYS), abi.encodeWithSelector(IAllowraArbSys.arbBlockHash.selector, n));
        if (!ok) revert SubcallFailed();
        h = w;
    }

    function _record(uint32 day, uint32 v, Day storage d, Fault f, bytes32 id) internal {
        if (faultRecorded[id]) revert AlreadyRecorded();
        faultRecorded[id] = true;
        d.faults += 1;
        emit FaultRecorded(day, v, f, id, msg.sender);
    }
}
