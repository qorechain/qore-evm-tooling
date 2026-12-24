import type { HardhatPlugin } from "hardhat/types/plugins";
import type { ConfigurationVariable } from "hardhat/types/config";

export type Hex = `0x${string}`;
export interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

/* ---------- constants ---------- */
export declare const QORE_TX_GAS_CAP: 16777216n;
export declare const QORE_CHAIN_IDS: Readonly<{ diana: 9800; mainnet: 9801 }>;
export interface QoreNetworkPreset {
  chainId: number;
  url: string;
  rest?: string;
  cosmosChainId?: string;
}
export declare const QORE_NETWORKS: Readonly<{ qoreDiana: QoreNetworkPreset; qoreMainnet: QoreNetworkPreset; qoreLocal: QoreNetworkPreset }>;
export declare const QORE_REST_BY_CHAIN: Readonly<Record<number, string>>;
export declare const QORE_EXPLORER_BROWSER_URL: Readonly<Record<number, string>>;
export declare const QORE_EXPLORER_API_URL: Readonly<Record<number, string>>;
export declare const QORE_PRECOMPILES: Readonly<Record<string, Hex>>;
export declare const STANDARD_PRECOMPILES: Readonly<Record<string, Hex>>;
export declare const CROSSVM_SELECTORS: Readonly<{ executeCrossVMCall: "0x3c11078c"; executeCrossVMCallWithCallback: "0xe152b7a0" }>;
export declare const BRIDGE_TARGET_VM: Readonly<{ COSMWASM: 1; SVM: 2 }>;
export declare const FEATURE_CROSSVM_CALLBACK: string;
export declare const FEATURE_GAS_CAP_EIP7825: string;

/* ---------- ABIs ---------- */
export declare const IQORE_CROSSVM_ABI: readonly unknown[];
export declare const IQORE_PQC_ABI: readonly unknown[];
export declare const IQORE_RISK_ABI: readonly unknown[];
export declare const IQORE_CONSENSUS_ABI: readonly unknown[];

/* ---------- gas-cap guard ---------- */
export declare class QoreGasCapError extends Error {
  readonly code: "QORE_GAS_CAP_EXCEEDED";
  readonly gas?: bigint;
  readonly cap: bigint;
  readonly method?: string;
}
export declare class QoreEstimateLimitError extends Error {
  readonly code: "QORE_ESTIMATE_LIMIT";
  readonly allowance: bigint;
  readonly cap: bigint;
}
export declare function estimateAllowance(message: string): bigint | undefined;
export declare function resolveCap(value: unknown): bigint | false;
export declare function assertGasWithinCap(gas: bigint | number | string, cap?: bigint, ctx?: { network?: string; chainId?: number }): void;
export declare function gasOfRawTransaction(raw: Hex): bigint | undefined;
export declare function checkRequest(req: { method: string; params?: unknown[] }, cap: bigint, ctx?: { network?: string; chainId?: number }): void;

/* ---------- config ---------- */
export interface QoreExplorerChainConfig {
  apiUrl?: string;
  browserUrl?: string;
}
export interface QoreUserConfig {
  /** false: do not add the qoreDiana / qoreMainnet / qoreLocal presets. */
  presets?: boolean;
  /** Accounts for the presets (default: [configVariable("QORE_PRIVATE_KEY")]). */
  accounts?: Array<string | ConfigurationVariable>;
  /** Per-transaction cap the guard enforces; false turns the guard off. Default 16,777,216. */
  gasCap?: number | bigint | string | false;
  /** Network names to guard (default: the presets). */
  guardNetworks?: string[];
  /** Chain ids to guard on any network name (default: 9800 and 9801). */
  guardChainIds?: number[];
  /** REST endpoints by network name, for status / window / precompile activity reads. */
  rest?: Record<string, string>;
  explorer?: {
    apiUrl?: string;
    apiKey?: string;
    browserUrl?: string;
    chains?: Record<number, QoreExplorerChainConfig>;
  };
}
export interface QoreResolvedConfig {
  gasCap: number | false;
  guardChainIds: number[];
  guardNetworks: string[];
  rest: Record<string, string>;
  explorer: {
    apiKey?: string;
    apiUrlOverride?: string;
    chains: Record<number, Required<QoreExplorerChainConfig>>;
  };
}
export declare function qorechainNetworks(opts?: { accounts?: Array<string | ConfigurationVariable>; configVariable?: (name: string) => ConfigurationVariable }): Record<string, unknown>;
export declare function withPresets<T extends Record<string, unknown>>(userConfig: T): T;
export declare function validateQoreConfig(userConfig: unknown): Array<{ path: string[]; message: string }>;
export declare function resolveQoreConfig(userConfig: unknown): QoreResolvedConfig;

/* ---------- precompiles ---------- */
export declare class PrecompileInactiveError extends Error {
  readonly code: "QORE_PRECOMPILE_INACTIVE";
  readonly precompile: string;
  readonly address: Hex;
}
export interface PqcKeyStatus {
  registered: boolean;
  algorithmId: number;
  pubkey: Hex;
  possessionProven: boolean;
}
export interface ConsensusParams {
  blockTimeMs: bigint;
  baseGasPrice: bigint;
  validatorSetSize: bigint;
  epoch: bigint;
}
export interface QoreStatus {
  rest: string;
  activePrecompiles: string[];
  precompiles: Record<string, boolean>;
  txGasCap?: number;
  precompileInputMaxBytes?: number;
  crossVmCallback?: boolean;
  gasCapEip7825?: boolean;
}
export interface CrossVmCallArgs {
  /** 1 = CosmWasm (default), 2 = SVM */
  targetVM?: 1 | 2;
  targetContract: string;
  /** hex, bytes, or an object (sent as JSON) */
  payload: Hex | Uint8Array | object;
}
export declare function pqcKeyStatus(provider: Eip1193, account: Hex): Promise<PqcKeyStatus>;
export declare function pqcVerify(provider: Eip1193, args: { pubkey: Hex; signature: Hex; message: Hex }): Promise<boolean>;
export declare function rlConsensusParams(provider: Eip1193): Promise<ConsensusParams>;
export declare function aiRiskScore(provider: Eip1193, txData: Hex): Promise<{ score: bigint; level: number }>;
export declare function aiAnomalyCheck(provider: Eip1193, sender: Hex, amountUqor: bigint): Promise<{ anomalyScore: bigint; flagged: boolean }>;
export declare function crossVmCallData(args: CrossVmCallArgs): Hex;
export declare function crossVmCallWithCallbackData(args: CrossVmCallArgs): Hex;
export declare function crossVmCallRequest(args: CrossVmCallArgs, opts?: { withCallback?: boolean }): { to: Hex; data: Hex; value: 0n };
export declare function decodeCrossVmResult(returnData: Hex): Hex;
export declare function qoreStatus(opts: { rest?: string; chainId?: number; fetch?: typeof fetch; retry?: { retries?: number; baseDelayMs?: number } }): Promise<QoreStatus>;
export declare function assertPrecompileActive(name: string, opts: { rest?: string; chainId?: number; fetch?: typeof fetch }): Promise<void>;
export declare function clearRestCache(): void;

/* ---------- explorer / verify ---------- */
export declare class EtherscanApiError extends Error {
  readonly httpStatus?: number;
  readonly body?: unknown;
  readonly url?: string;
}
export type VerifyState = "pending" | "pass" | "fail" | "already";
export declare class EtherscanClient {
  constructor(opts: { apiUrl: string; apiKey?: string; chainId?: number; fetch?: typeof fetch });
  readonly apiUrl: string;
  verifySourceCode(p: {
    address: Hex;
    standardJsonInput: object | string;
    contractName: string;
    compilerVersion: string;
    constructorArgs?: string;
    licenseType?: string | number;
    /** QoreChain extension: the explorer checks creation code and constructor args against this tx. */
    creationTxHash?: Hex;
    codeFormat?: "solidity-standard-json-input" | "vyper-json";
  }): Promise<{ guid?: string; alreadyVerified?: boolean; body: unknown }>;
  checkVerifyStatus(guid: string): Promise<{ state: VerifyState; message: string; body: unknown }>;
  waitForVerification(guid: string, opts?: { intervalMs?: number; timeoutMs?: number }): Promise<{ state: VerifyState; message: string }>;
  getSourceCode(address: Hex): Promise<{ verified: boolean; entry?: Record<string, string>; body: unknown }>;
}
export declare function normalizeCompilerVersion(v: string): string;
export declare function constructorArgsFromCreationInput(creationInput: Hex, bytecode: Hex): string;
export declare function encodeConstructorArgs(abi: readonly unknown[], args: unknown[]): string;
export declare function verificationInputFromArtifacts(artifacts: unknown, contract: string): Promise<{ standardJsonInput: object; contractName: string; compilerVersion: string; artifact: any }>;
/** One of: constructorArgs (JSON array string), constructorArgsHex, deployTx (read from the chain). */
export declare function resolveConstructorArgs(opts: { artifact: any; constructorArgs?: string; constructorArgsHex?: string; deployTx?: Hex; provider?: Eip1193 }): Promise<string>;
export declare function submitVerification(opts: {
  explorer: { apiUrl: string; apiKey?: string; browserUrl?: string };
  chainId: number;
  address: Hex;
  input: { standardJsonInput: object; contractName: string; compilerVersion: string };
  constructorArgs?: string;
  creationTxHash?: Hex;
  wait?: boolean;
  pollIntervalMs?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}): Promise<{ status: VerifyState | "submitted"; message?: string; guid?: string; address: Hex }>;

/* ---------- Hardhat type extensions ---------- */
export interface QoreConnectionHelpers {
  gasCap: number | false;
  assertGasWithinCap(gas: bigint | number | string): void;
  chainId(): Promise<number>;
  status(): Promise<QoreStatus>;
  assertPrecompileActive(name: string): Promise<void>;
  evmWindow(address: Hex): Promise<unknown>;
  qorAddress(evmAddress: Hex): string;
  pqcKeyStatus(account: Hex): Promise<PqcKeyStatus>;
  pqcVerify(args: { pubkey: Hex; signature: Hex; message: Hex }): Promise<boolean>;
  rlConsensusParams(): Promise<ConsensusParams>;
  aiRiskScore(txData: Hex): Promise<{ score: bigint; level: number }>;
  aiAnomalyCheck(sender: Hex, amountUqor: bigint): Promise<{ anomalyScore: bigint; flagged: boolean }>;
  crossVmCallData: typeof crossVmCallData;
  crossVmCallWithCallbackData: typeof crossVmCallWithCallbackData;
  crossVmCallRequest: typeof crossVmCallRequest;
  decodeCrossVmResult: typeof decodeCrossVmResult;
}

declare module "hardhat/types/config" {
  interface HardhatUserConfig {
    qorechain?: QoreUserConfig;
  }
  interface HardhatConfig {
    qorechain: QoreResolvedConfig;
  }
}

declare module "hardhat/types/network" {
  interface NetworkConnection<ChainTypeT> {
    qore: QoreConnectionHelpers;
  }
}

declare const plugin: HardhatPlugin;
export default plugin;
