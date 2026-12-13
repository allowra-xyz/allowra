// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Test token whose balances and allowances live at chosen mapping bases, so one contract can stand in for each
///         storage layout the ledger supports (namespaced stock-token layout, WETH9-style, USDG-style).
contract MockLayoutToken {
    bytes32 public immutable balanceBase;
    bytes32 public immutable allowanceBase;
    bytes32 public uid; // storage, so tokens of one layout share one code hash (like proxies of one beacon)

    constructor(bytes32 balanceBase_, bytes32 allowanceBase_, bytes32 uid_) {
        balanceBase = balanceBase_;
        allowanceBase = allowanceBase_;
        uid = uid_;
    }

    function _bal(address o) internal view returns (bytes32) {
        return keccak256(abi.encode(o, balanceBase));
    }

    function _alw(address o, address s) internal view returns (bytes32) {
        return keccak256(abi.encode(s, keccak256(abi.encode(o, allowanceBase))));
    }

    /// Stock tokens report a share multiplier (1e18 = one token per share).
    function uiMultiplier() external pure returns (uint256) {
        return 1e18;
    }

    function balanceOf(address o) public view returns (uint256 v) {
        bytes32 k = _bal(o);
        assembly {
            v := sload(k)
        }
    }

    function allowance(address o, address s) public view returns (uint256 v) {
        bytes32 k = _alw(o, s);
        assembly {
            v := sload(k)
        }
    }

    function mint(address to, uint256 amt) external {
        bytes32 k = _bal(to);
        uint256 v = balanceOf(to) + amt;
        assembly {
            sstore(k, v)
        }
    }

    function approve(address s, uint256 amt) external returns (bool) {
        bytes32 k = _alw(msg.sender, s);
        assembly {
            sstore(k, amt)
        }
        return true;
    }
}

/// @notice Permit2-shaped allowance store: mapping at slot 1, (amount uint160 | expiration uint48 | nonce uint48) packed.
contract MockPermit2 {
    mapping(address => mapping(uint256 => uint256)) public nonceBitmap; // slot 0
    struct Packed {
        uint160 amount;
        uint48 expiration;
        uint48 nonce;
    }
    mapping(address => mapping(address => mapping(address => Packed))) public allowance; // slot 1

    function approve(address token, address spender, uint160 amount, uint48 expiration) external {
        allowance[msg.sender][token][spender] = Packed(amount, expiration, allowance[msg.sender][token][spender].nonce);
    }
}

/// @notice Token factory stand-in: names the token it deployed for a uid.
contract MockFactory {
    mapping(bytes32 => address) public tokenAddress;

    function set(bytes32 uid, address token) external {
        tokenAddress[uid] = token;
    }
}

/// @notice ArbSys stand-in for tests: block numbers and hashes are whatever the test sets.
contract MockArbSys {
    uint256 public arbBlockNumber;
    mapping(uint256 => bytes32) public hashes;

    function setNumber(uint256 n) external {
        arbBlockNumber = n;
    }

    function setHash(uint256 n, bytes32 h) external {
        hashes[n] = h;
    }

    function arbBlockHash(uint256 n) external view returns (bytes32) {
        require(n < arbBlockNumber && n + 256 >= arbBlockNumber, "range");
        return hashes[n];
    }
}

/// @notice Token whose uid() burns more gas than any sane read: used to show a heavy answer is treated as the token's own.
contract GasHog {
    function uid() external pure returns (bytes32) {
        uint256 x;
        for (uint256 i; i < 100000; i++) x += i;
        return bytes32(x);
    }
}

/// Chainlink-shaped price feed for local end-to-end runs.
contract MockFeed {
    int256 public answer;
    string public description;
    uint256 public updatedAt;

    constructor(int256 answer_, string memory description_) {
        answer = answer_;
        description = description_;
        updatedAt = block.timestamp;
    }

    function decimals() external pure returns (uint8) {
        return 8;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}
