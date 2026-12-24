import { getAddress } from "viem";
import { verificationInputFromArtifacts, resolveConstructorArgs, submitVerification } from "../verify.js";
import { explorerFor } from "../config.js";

export default async function qoreVerify(args, hre) {
  const conn = await hre.network.getOrCreate();
  const chainId = await conn.qore.chainId();
  const explorer = explorerFor(hre.config.qorechain, chainId, { apiUrl: args.apiUrl, apiKey: args.apiKey, browserUrl: args.browserUrl });
  if (!explorer.apiUrl) {
    throw new Error(
      `no explorer API URL for chain ${chainId} (not a QoreChain network): set qorechain.explorer.chains[${chainId}].apiUrl, ` +
        "QORE_EXPLORER_API_URL, or pass --api-url",
    );
  }
  const address = getAddress(args.address);
  const code = await conn.provider.request({ method: "eth_getCode", params: [address, "latest"] });
  if (!code || code === "0x") throw new Error(`no contract code at ${address} on ${conn.networkName}`);

  const input = await verificationInputFromArtifacts(hre.artifacts, args.contract);
  const constructorArgs = await resolveConstructorArgs({
    artifact: input.artifact,
    constructorArgs: args.constructorArgs,
    constructorArgsHex: args.constructorArgsHex,
    deployTx: args.deployTx,
    provider: conn.provider,
  });
  console.log(`verifying ${input.contractName} at ${address} on chain ${chainId} (${input.compilerVersion})`);
  console.log(`explorer API: ${explorer.apiUrl}`);
  const res = await submitVerification({
    explorer,
    chainId,
    address,
    input,
    constructorArgs,
    // QoreChain extension: with the creation tx the explorer checks the constructor arguments too.
    creationTxHash: args.deployTx || undefined,
    wait: !args.noWait,
    log: (m) => console.log(m),
  });
  if (res.status === "pass" || res.status === "already") {
    console.log(`verified: ${explorer.browserUrl ? `${explorer.browserUrl.replace(/\/+$/, "")}/address/${address}` : address}`);
  } else if (res.status === "submitted") {
    console.log(`submitted (guid ${res.guid}); check later with the explorer`);
  } else {
    throw new Error(`verification failed: ${res.message}`);
  }
  return res;
}
