/*
 * Fixed Robinhood Chain (4663) addresses, storage layouts and event topics. Every value was read from the chain on 14 Dec 2026
 * (eth_getCode, eth_call with state overrides, the factory's own events); see referensi/REVIEW.txt.
 */

/** Robinhood's stock-token factory: tokenAddress(uid) names the token it deployed. */
export const STOCK_FACTORY = "0x4783c67b63de2b358ac5951a7d41f47a38f3c046" as const;
/** Runtime code hash of every official stock token (a 283-byte beacon proxy). */
export const STOCK_PROXY_CODEHASH = "0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630" as const;
/** Multicall3, canonical address. */
export const MULTICALL3 = "0xca11bde05977b3631167028862be2a173976ca11" as const;
/** Chainlink ETH / USD standard proxy on Robinhood Chain, 8 decimals. */
export const ETH_USD_FEED = "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9" as const;
/** Wrapped ETH and USDG (Global Dollar) as they trade on Robinhood Chain; matched by address, never by symbol. */
export const WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73" as const;
export const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168" as const;
/** Uniswap's Permit2 (canonical address, 9,152 bytes of code on Robinhood Chain). */
export const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3" as const;

/**
 * Storage layouts, found with eth_call state overrides (scripts/probe-layout2.mjs): balances[owner] at keccak(owner . base),
 * allowances[owner][spender] at keccak(spender . keccak(owner . base)).
 */
export const LAYOUTS = {
  /** Official stock tokens: OpenZeppelin v5 namespaced ERC-20 storage ("openzeppelin.storage.ERC20"). */
  stock: { balanceBase: "0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00", allowanceBase: "0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace01" },
  usdg: { balanceBase: "0x0000000000000000000000000000000000000000000000000000000000000001", allowanceBase: "0x0000000000000000000000000000000000000000000000000000000000000003" },
  weth: { balanceBase: "0x0000000000000000000000000000000000000000000000000000000000000033", allowanceBase: "0x0000000000000000000000000000000000000000000000000000000000000034" },
  /** Permit2 allowance[owner][token][spender] at slot base 1: amount uint160 | expiration uint48 | nonce uint48. */
  permit2AllowanceBase: "0x0000000000000000000000000000000000000000000000000000000000000001",
} as const;

/** ERC-1967 slots: implementation, admin, beacon. */
export const IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc" as const;
export const ADMIN_SLOT = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103" as const;
export const BEACON_SLOT = "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50" as const;
export const PROXY_SLOTS = [IMPL_SLOT, ADMIN_SLOT, BEACON_SLOT] as const;

/** ERC-20 Approval(owner, spender, value). */
export const APPROVAL_TOPIC = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925" as const;
