// `connection.qore`: QoreChain helpers bound to one Hardhat network connection.

import { evmWindowStatus, toQorAddress } from "@qorechain/evm";
import * as pc from "./precompiles.js";
import { assertGasWithinCap } from "./gas-guard.js";
import { restFor } from "./config.js";

export function makeQoreHelpers(connection, resolved, chainIdOf) {
  const provider = connection.provider;
  const restOf = async () => {
    const chainId = await chainIdOf();
    const rest = restFor(resolved, connection.networkName, chainId);
    if (!rest) throw new Error(`no QoreChain REST endpoint for network "${connection.networkName}" (chain ${chainId}); set qorechain.rest.${connection.networkName}`);
    return rest;
  };
  return {
    /** The per-transaction gas cap the guard enforces (false when off). */
    gasCap: resolved.gasCap,
    assertGasWithinCap: (gas) => assertGasWithinCap(gas, resolved.gasCap === false ? undefined : BigInt(resolved.gasCap), { network: connection.networkName }),
    chainId: chainIdOf,
    /** Active precompiles, gas cap in force and feature switches, read from the network's REST endpoint. */
    status: async () => pc.qoreStatus({ rest: await restOf() }),
    assertPrecompileActive: async (name) => pc.assertPrecompileActive(name, { rest: await restOf() }),
    /** The EVM authorisation window of an address (0x or qor1), read-only. */
    evmWindow: async (address) => evmWindowStatus({ rest: await restOf(), address }),
    qorAddress: (evmAddress) => toQorAddress(evmAddress),
    pqcKeyStatus: (account) => pc.pqcKeyStatus(provider, account),
    pqcVerify: (args) => pc.pqcVerify(provider, args),
    rlConsensusParams: () => pc.rlConsensusParams(provider),
    aiRiskScore: (txData) => pc.aiRiskScore(provider, txData),
    aiAnomalyCheck: (sender, amountUqor) => pc.aiAnomalyCheck(provider, sender, amountUqor),
    crossVmCallData: pc.crossVmCallData,
    crossVmCallWithCallbackData: pc.crossVmCallWithCallbackData,
    crossVmCallRequest: pc.crossVmCallRequest,
    decodeCrossVmResult: pc.decodeCrossVmResult,
  };
}
