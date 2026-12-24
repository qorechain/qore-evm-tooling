// Build an Etherscan verification request from Hardhat 3 artifacts and submit it.

import fs from "node:fs/promises";
import { encodeAbiParameters } from "viem";
import { EtherscanClient, constructorArgsFromCreationInput, normalizeCompilerVersion } from "./etherscan.js";

/** Encode constructor arguments with the artifact's ABI. `args` is an array (JSON-decoded). */
export function encodeConstructorArgs(abi, args) {
  const ctor = abi.find((x) => x.type === "constructor");
  const inputs = ctor?.inputs ?? [];
  if (inputs.length !== args.length) {
    throw new Error(`the constructor takes ${inputs.length} argument(s), ${args.length} given`);
  }
  if (inputs.length === 0) return "";
  return encodeAbiParameters(inputs, args).slice(2);
}

/**
 * Everything verifysourcecode needs, from a Hardhat 3 project.
 * @returns {Promise<{ standardJsonInput: object, contractName: string, compilerVersion: string, artifact: object }>}
 */
export async function verificationInputFromArtifacts(artifacts, contract) {
  const artifact = await artifacts.readArtifact(contract);
  if (!artifact.buildInfoId) throw new Error(`artifact ${contract} has no build info id; run npx hardhat build`);
  const buildInfoPath = await artifacts.getBuildInfoPath(artifact.buildInfoId);
  if (!buildInfoPath) throw new Error(`build info ${artifact.buildInfoId} not found; run npx hardhat build`);
  const buildInfo = JSON.parse(await fs.readFile(buildInfoPath, "utf8"));
  const sourceName = artifact.inputSourceName ?? artifact.sourceName;
  if (!buildInfo.input?.sources?.[sourceName]) {
    throw new Error(`source ${sourceName} is not in the build info input`);
  }
  return {
    standardJsonInput: buildInfo.input,
    contractName: `${sourceName}:${artifact.contractName}`,
    compilerVersion: normalizeCompilerVersion(buildInfo.solcLongVersion ?? buildInfo.solcVersion),
    artifact,
  };
}

/** Resolve constructor args from one of: JSON array string, raw hex, or the creation tx. */
export async function resolveConstructorArgs({ artifact, constructorArgs, constructorArgsHex, deployTx, provider }) {
  const given = [constructorArgs, constructorArgsHex, deployTx].filter((x) => x !== undefined && x !== "");
  if (given.length > 1) throw new Error("pass only one of --constructor-args, --constructor-args-hex, --deploy-tx");
  if (constructorArgsHex) {
    const h = constructorArgsHex.replace(/^0x/i, "");
    if (!/^[0-9a-fA-F]*$/.test(h) || h.length % 2) throw new Error("--constructor-args-hex is not hex");
    return h.toLowerCase();
  }
  if (deployTx) {
    const tx = await provider.request({ method: "eth_getTransactionByHash", params: [deployTx] });
    if (!tx) throw new Error(`transaction ${deployTx} not found`);
    if (tx.to) throw new Error(`transaction ${deployTx} is not a contract creation`);
    return constructorArgsFromCreationInput(tx.input, artifact.bytecode);
  }
  let args = [];
  if (constructorArgs) {
    try {
      args = JSON.parse(constructorArgs);
    } catch {
      throw new Error("--constructor-args must be a JSON array, e.g. '[42, \"0xabc...\"]'");
    }
    if (!Array.isArray(args)) throw new Error("--constructor-args must be a JSON array");
  }
  return encodeConstructorArgs(artifact.abi, args);
}

/** Submit and (optionally) wait. Returns a summary object. */
export async function submitVerification({ explorer, chainId, address, input, constructorArgs, creationTxHash, wait = true, pollIntervalMs, timeoutMs, submitRetry, fetch: fetchImpl, log = () => {} }) {
  const client = new EtherscanClient({ apiUrl: explorer.apiUrl, apiKey: explorer.apiKey, chainId, fetch: fetchImpl });
  const already = await client.getSourceCode(address).catch(() => undefined);
  if (already?.verified) {
    log(`already verified: ${address}`);
    return { status: "already", address };
  }
  const sub = await client.verifySourceCode({
    address,
    standardJsonInput: input.standardJsonInput,
    contractName: input.contractName,
    compilerVersion: input.compilerVersion,
    constructorArgs,
    creationTxHash,
  }, { onRetry: ({ attempt, waitMs }) => log(`explorer submit limit reached; retry ${attempt} in ${Math.round(waitMs / 1000)} s`), ...submitRetry });
  if (sub.alreadyVerified) return { status: "already", address };
  log(`submitted, guid ${sub.guid}`);
  if (!wait) return { status: "submitted", guid: sub.guid, address };
  const res = await client.waitForVerification(sub.guid, { intervalMs: pollIntervalMs, timeoutMs });
  return { status: res.state, message: res.message, guid: sub.guid, address };
}
