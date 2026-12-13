import type { Abi } from "viem";
import ledgerAbi from "@/lib/contracts/ledger-abi.json";
import bytecode from "@/lib/contracts/bytecode.json";

/** AllowraLedger, from the forge build (scripts/contracts-artifacts.mjs). */
export const LEDGER_ABI = ledgerAbi as Abi;
export const CREATION = bytecode as { AllowraLedger: `0x${string}`; creationSha256: string };
