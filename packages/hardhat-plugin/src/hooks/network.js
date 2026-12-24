import { checkRequest, assertGasWithinCap, toGas, isOverCapEstimateError, estimateAllowance, QoreGasCapError, QoreEstimateLimitError } from "../gas-guard.js";
import { makeQoreHelpers } from "../connection.js";

// Hardhat's `next` is a single-use continuation (it advances a shared index), so
// side requests (chain id, gas estimate) go through `connection.provider.request`,
// which re-enters the whole chain; this hook passes those methods straight through.

// Per-connection cache of the chain id (asked once when the config does not say).
const chainIds = new WeakMap();

async function chainIdOf(connection) {
  if (connection.networkConfig?.chainId !== undefined) return Number(connection.networkConfig.chainId);
  if (!chainIds.has(connection)) {
    chainIds.set(
      connection,
      connection.provider
        .request({ method: "eth_chainId", params: [] })
        .then((h) => Number(BigInt(h)))
        .catch(() => undefined),
    );
  }
  return chainIds.get(connection);
}

async function isGuarded(context, connection) {
  const q = context.config.qorechain;
  if (!q || q.gasCap === false) return false;
  if (q.guardNetworks.includes(connection.networkName)) return true;
  const id = await chainIdOf(connection);
  return id !== undefined && q.guardChainIds.includes(id);
}

const toHexQ = (n) => `0x${BigInt(n).toString(16)}`;

export default async () => ({
  async newConnection(context, next) {
    const connection = await next(context);
    const q = context.config.qorechain;
    const ask = () =>
      connection.networkConfig?.chainId !== undefined
        ? Promise.resolve(Number(connection.networkConfig.chainId))
        : connection.provider.request({ method: "eth_chainId" }).then((h) => Number(BigInt(h)));
    connection.qore = makeQoreHelpers(connection, q, ask);
    return connection;
  },

  async onRequest(context, connection, request, next) {
    const method = request?.method;
    if (method !== "eth_sendTransaction" && method !== "eth_sendRawTransaction" && method !== "eth_signTransaction") {
      return next(context, connection, request);
    }
    if (!(await isGuarded(context, connection))) return next(context, connection, request);
    const cap = BigInt(context.config.qorechain.gasCap);
    const ctx = { network: connection.networkName, chainId: await chainIdOf(connection) };

    // A gas limit the request carries (or the signed bytes carry) is checked as is.
    checkRequest(request, cap, ctx);

    // eth_sendTransaction without gas: Hardhat would fill it later (fixed network gas, or
    // estimate x gasMultiplier). Fill it here the same way so the guard sees the final value.
    if (method !== "eth_sendRawTransaction") {
      const tx = request.params?.[0];
      if (tx && tx.gas === undefined && tx.gasLimit === undefined) {
        const cfg = connection.networkConfig ?? {};
        let gas;
        if (cfg.gas !== undefined && cfg.gas !== "auto") {
          gas = toGas(cfg.gas);
        } else {
          let est;
          let estErr;
          try {
            // Fee fields are left out of the estimate: with a fee, the node bounds the estimate by
            // what the balance can pay, and "exceeds allowance" would then be about funds, not the cap.
            const { gasPrice, maxFeePerGas, maxPriorityFeePerGas, ...forEstimate } = tx;
            est = await connection.provider.request({ method: "eth_estimateGas", params: [forEstimate] });
          } catch (e) {
            estErr = e?.message ?? String(e);
          }
          // An estimate that fails for lack of gas means the transaction needs more than the
          // cap (the node bounds estimates by it): refuse here, so nothing is sent. Any other
          // failure (a revert) goes on to the send, which reports it as usual.
          if (estErr !== undefined && isOverCapEstimateError(estErr)) {
            const estimateError = estErr.split("\n")[0].slice(0, 200);
            const allowance = estimateAllowance(estErr);
            if (allowance !== undefined && allowance < cap) {
              throw new QoreEstimateLimitError({ allowance, cap, ...ctx, estimateError });
            }
            throw new QoreGasCapError({ cap, ...ctx, method, estimateError });
          }
          if (typeof est === "string" && est) {
            const mult = Number(cfg.gasMultiplier ?? 1);
            gas = BigInt(Math.floor(Number(BigInt(est)) * mult));
          }
        }
        if (gas !== undefined) {
          assertGasWithinCap(gas, cap, { ...ctx, method });
          request = { ...request, params: [{ ...tx, gas: toHexQ(gas) }, ...request.params.slice(1)] };
        }
      }
    }
    return next(context, connection, request);
  },
});
