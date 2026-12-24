export default async function qoreWindow(args, hre) {
  const conn = await hre.network.getOrCreate();
  let address = args.address;
  if (!address) {
    const accounts = await conn.provider.request({ method: "eth_accounts" });
    address = accounts?.[0];
  }
  if (!address) throw new Error("pass --address or configure an account");
  const w = await conn.qore.evmWindow(address);
  const out = JSON.stringify(w, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
  console.log(`EVM authorisation window of ${address}:`);
  console.log(out);
  if (!w.live) console.log("no live window: EVM transactions from this account are refused until one is opened (native lane, PQC signed)");
  return w;
}
