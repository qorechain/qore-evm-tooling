// A local mock of the QoreChain explorer's Etherscan-compatible verification API
// (explorer API shape v1, 2026-12-22), for tests and for recording exactly what
// Hardhat, hardhat-verify and forge send.
//
//   node mock/etherscan-mock.js [port] [--require-key KEY] [--log requests.jsonl]
//
// Routes: /api/etherscan/testnet (9800), /api/etherscan/mainnet (9801), and /api with a
// required `chainid`; on a per-network path a `chainid` must match. It checks the request
// shape (fields, standard JSON input, compiler version format, constructor args hex),
// accepts the QoreChain `creationTxHash` extension, answers "Pending in queue" on the
// first poll and "Pass - Verified" after, and serves getsourcecode / getabi. It does not
// recompile.

import http from "node:http";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const COMPILER_RE = /^(v\d+\.\d+\.\d+(-[\w.]+)?\+commit\.[0-9a-f]{8}|vyper:\d+\.\d+\.\d+)$/;
const NETWORK_PATHS = { "/api/etherscan/testnet": "9800", "/api/etherscan/mainnet": "9801" };

// Explorer v1 rules mirrored here (explorer commit aee3e15):
// - only verifysourcecode is rate limited, per IP: `submitLimit` per `submitWindowMs`
//   (explorer: 20 per 10 minutes), answer HTTP 429 "Max rate limit reached, please try again later";
//   polls and reads are never limited;
// - getsourcecode: OptimizationUsed "1"/"0" and Runs a number string ("200"); unverified "0"/"0";
// - contractname paths may contain ../ (only the sources in the request are compiled);
// - verification is per network; a chainid that does not match the endpoint is refused.
export function startMockExplorer({ port = 0, requireApiKey, logFile, submitLimit = 20, submitWindowMs = 10 * 60 * 1000 } = {}) {
  const requests = [];
  const submits = new Map(); // ip -> [timestamps]
  const jobs = new Map(); // guid -> { address, contractName, polls, ok, reason }
  const verified = new Map(); // `${chain}:${address(lower)}` -> entry
  let n = 0;

  const send = (res, code, body) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = "";
    for await (const c of req) raw += c;
    const ctype = req.headers["content-type"] ?? "";
    let form = {};
    if (raw) {
      if (ctype.includes("application/json")) {
        try {
          form = JSON.parse(raw);
        } catch {
          form = {};
        }
      } else {
        form = Object.fromEntries(new URLSearchParams(raw));
      }
    }
    const p = { ...Object.fromEntries(url.searchParams), ...form };
    const record = {
      at: new Date().toISOString(),
      method: req.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      contentType: ctype,
      fields: Object.fromEntries(Object.entries(form).map(([k, v]) => [k, k === "sourceCode" ? `<${String(v).length} chars>` : v])),
    };
    requests.push(record);
    if (logFile) fs.appendFileSync(logFile, JSON.stringify(record) + "\n");

    const path = url.pathname.replace(/\/+$/, "");
    let chain;
    if (NETWORK_PATHS[path]) {
      chain = NETWORK_PATHS[path];
      if (p.chainid !== undefined && String(p.chainid) !== chain) {
        return send(res, 200, { status: "0", message: "NOTOK", result: `chainid ${p.chainid} does not match this network (${chain})` });
      }
    } else if (path === "/api") {
      if (!p.chainid) return send(res, 200, { status: "0", message: "NOTOK", result: "Missing or unsupported chainid parameter (required for v2 api)" });
      if (!["9800", "9801"].includes(String(p.chainid))) return send(res, 200, { status: "0", message: "NOTOK", result: `unsupported chainid ${p.chainid}` });
      chain = String(p.chainid);
    } else {
      return send(res, 404, { status: "0", message: "NOTOK", result: "not found" });
    }
    record.chain = chain;
    const key = (a) => `${chain}:${String(a ?? "").toLowerCase()}`;

    if (requireApiKey && p.apikey !== requireApiKey) {
      return send(res, 200, { status: "0", message: "NOTOK", result: "Invalid API Key" });
    }
    if (p.module !== "contract") return send(res, 200, { status: "0", message: "NOTOK", result: "Unknown module" });

    if (p.action === "verifysourcecode") {
      const ip = req.socket.remoteAddress ?? "?";
      const now = Date.now();
      const recent = (submits.get(ip) ?? []).filter((t) => now - t < submitWindowMs);
      if (recent.length >= submitLimit) {
        submits.set(ip, recent);
        return send(res, 429, { status: "0", message: "NOTOK", result: "Max rate limit reached, please try again later" });
      }
      recent.push(now);
      submits.set(ip, recent);
      if (req.method !== "POST") return send(res, 200, { status: "0", message: "NOTOK", result: "verifysourcecode must be POST" });
      const address = String(p.contractaddress ?? "");
      if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return send(res, 200, { status: "0", message: "NOTOK", result: "Invalid contractaddress" });
      if (verified.has(key(address))) return send(res, 200, { status: "0", message: "NOTOK", result: "Contract source code already verified" });
      let reason;
      let input;
      const fmt = p.codeformat ?? "solidity-single-file";
      if (fmt !== "solidity-standard-json-input") reason = `unsupported codeformat ${fmt}`;
      else {
        try {
          input = JSON.parse(p.sourceCode);
        } catch {
          reason = "sourceCode is not JSON";
        }
      }
      const [file, name] = String(p.contractname ?? "").split(/:(?=[^:]+$)/);
      if (!reason && (!file || !name)) reason = "contractname must be path:Name";
      if (!reason && !input?.sources?.[file]) reason = `source ${file} not in the standard JSON input`;
      if (!reason && input?.language !== "Solidity") reason = "standard JSON input language must be Solidity";
      if (!reason && !COMPILER_RE.test(String(p.compilerversion ?? ""))) reason = `bad compilerversion ${p.compilerversion}`;
      const args = p.constructorArguements ?? p.constructorArguments ?? "";
      if (!reason && !/^([0-9a-fA-F]{2})*$/.test(args)) reason = "constructor arguments must be hex without 0x";
      const creationTxHash = p.creationTxHash;
      if (!reason && creationTxHash !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(creationTxHash)) reason = "creationTxHash must be a 0x 32-byte hash";
      const guid = `mockguid${String(++n).padStart(6, "0")}${Date.now().toString(36)}`.padEnd(50, "0").slice(0, 50);
      jobs.set(guid, { chain, address, contractName: name, file, compiler: p.compilerversion, args, creationTxHash, input: p.sourceCode, polls: 0, ok: !reason, reason });
      return send(res, 200, { status: "1", message: "OK", result: guid });
    }

    if (p.action === "checkverifystatus") {
      const job = jobs.get(String(p.guid ?? ""));
      if (!job) return send(res, 200, { status: "0", message: "NOTOK", result: "Unknown UID" });
      job.polls += 1;
      if (job.polls === 1) return send(res, 200, { status: "0", message: "NOTOK", result: "Pending in queue" });
      if (!job.ok) return send(res, 200, { status: "0", message: "NOTOK", result: `Fail - Unable to verify. ${job.reason}` });
      if (job.chain !== chain) return send(res, 200, { status: "0", message: "NOTOK", result: "Unknown UID" });
      verified.set(`${job.chain}:${job.address.toLowerCase()}`, {
        // standard JSON input comes back wrapped in an extra pair of braces, as on Etherscan
        SourceCode: `{${job.input}}`,
        ABI: "[]",
        ContractName: String(job.contractName).split(":").pop(),
        CompilerVersion: job.compiler,
        CompilerType: String(job.compiler).startsWith("vyper:") ? "vyper" : "solc-j",
        OptimizationUsed: "1",
        Runs: "200",
        ConstructorArguments: job.args,
        EVMVersion: "Default",
        Library: "",
        ContractFileName: job.file,
        LicenseType: "",
        Proxy: "0",
        Implementation: "",
        SwarmSource: "",
        SimilarMatch: "",
        MatchType: "perfect",
        ConstructorArgumentsChecked: job.creationTxHash ? "1" : "0",
        CreationTxHash: job.creationTxHash ?? "",
      });
      return send(res, 200, { status: "1", message: "OK", result: "Pass - Verified" });
    }

    if (p.action === "getabi") {
      // forge calls this first to see whether the contract is already verified
      const e = verified.get(key(p.address));
      if (!e) return send(res, 200, { status: "0", message: "NOTOK", result: "Contract source code not verified" });
      return send(res, 200, { status: "1", message: "OK", result: e.ABI });
    }

    if (p.action === "getsourcecode") {
      const e = verified.get(key(p.address));
      const empty = {
        SourceCode: "",
        ABI: "Contract source code not verified",
        ContractName: "",
        CompilerVersion: "",
        OptimizationUsed: "0",
        Runs: "0",
        ConstructorArguments: "",
        EVMVersion: "",
        Library: "",
        LicenseType: "",
        Proxy: "0",
        Implementation: "",
        SwarmSource: "",
      };
      return send(res, 200, { status: "1", message: "OK", result: [e ?? empty] });
    }

    return send(res, 200, { status: "0", message: "NOTOK", result: `Unknown action ${p.action}` });
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: p } = server.address();
      resolve({
        url: `http://127.0.0.1:${p}/api/etherscan/testnet`,
        resetLimits: () => submits.clear(),
        urlFor: (chainId) => `http://127.0.0.1:${p}/api/etherscan/${Number(chainId) === 9801 ? "mainnet" : "testnet"}`,
        v2Url: `http://127.0.0.1:${p}/api`,
        port: p,
        requests,
        jobs,
        verified,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const port = Number(argv.find((a) => /^\d+$/.test(a)) ?? 8790);
  const keyIdx = argv.indexOf("--require-key");
  const logIdx = argv.indexOf("--log");
  const m = await startMockExplorer({
    port,
    requireApiKey: keyIdx >= 0 ? argv[keyIdx + 1] : undefined,
    logFile: logIdx >= 0 ? argv[logIdx + 1] : undefined,
  });
  console.log(`mock explorer API at ${m.urlFor(9800)} and ${m.urlFor(9801)} (and ${m.v2Url}?chainid=)`);
}
