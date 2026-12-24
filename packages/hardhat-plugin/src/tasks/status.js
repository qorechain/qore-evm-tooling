export default async function qoreStatus(_args, hre) {
  const conn = await hre.network.getOrCreate();
  const chainId = await conn.qore.chainId();
  const s = await conn.qore.status();
  const cfgCap = hre.config.qorechain.gasCap;
  console.log(`network:            ${conn.networkName} (EVM chain ${chainId})`);
  console.log(`REST:               ${s.rest}`);
  console.log(`tx gas cap (chain): ${s.txGasCap ?? "unknown"}${s.gasCapEip7825 ? " (EIP-7825 default)" : ""}`);
  console.log(`tx gas cap (guard): ${cfgCap === false ? "off" : cfgCap}`);
  if (cfgCap !== false && s.txGasCap !== undefined && s.txGasCap !== cfgCap) {
    console.log(`  note: the network's cap (${s.txGasCap}) differs from the guard's (${cfgCap}); the stricter one decides what you can send`);
  }
  console.log(`bridge callback:    ${s.crossVmCallback === undefined ? "unknown" : s.crossVmCallback ? "enabled" : "not enabled"}`);
  console.log("precompiles:");
  for (const [name, on] of Object.entries(s.precompiles)) console.log(`  ${on ? "active  " : "inactive"} ${name}`);
  return s;
}
