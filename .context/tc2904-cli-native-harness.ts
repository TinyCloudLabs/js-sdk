// TC-2904 #976 loopback smoke: real node 1.26.2 binary, synthetic owner and agent, a local OpenKey stand-in.
// Run from the cli-lease worktree with bun, after `bun run --cwd packages/cli build`:
//   TC2904_NODE_SHA256=<sha> bun /home/tinycloud/scratch/research/renewals/tc2904-cli-native-harness.ts
// Original grant ~955 s, lease ~1150 s, no node restart, no test clock. Only loopback origins are contacted
// in-process; the CLI child gets loopback hosts for node, registry, links API and OpenKey.
import { createCipheriv, createECDH, createHash, createHmac, randomBytes } from "node:crypto";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { blake3 } from "@noble/hashes/blake3";
import { ed25519 } from "@noble/curves/ed25519";
import { bases } from "multiformats/basics";
import { SiweMessage } from "siwe";

const worktree = "/home/tinycloud/github/tinycloud-dev/worktrees/js-sdk/feat/tc-2904-cli-lease-adoption";
const nodeBinary = "/var/tmp/tc2904-node-artifact/tinycloud";
const expectedNodeSha = process.env.TC2904_NODE_SHA256 ?? "";
const proofId = randomBytes(6).toString("hex");
const root = `/var/tmp/tc2904-cli-proof-${proofId}`;
const privateDir = join(root, "private");
const dataDir = join(privateDir, "data");
const home = join(privateDir, "home");
const tcHome = join(home, "tc");
const tmp = join(privateDir, "tmp");
for (const dir of [root, privateDir, dataDir, home, tcHome, tmp]) { mkdirSync(dir, { recursive: true, mode: 0o700 }); chmodSync(dir, 0o700); }
process.env.HOME = home; process.env.TC_HOME = tcHome; process.env.TC_NO_POPUP = "1"; process.env.TC_AUTH_NO_POPUP = "1";

const evidence: Record<string, unknown> = { result: "FAIL", stage: "setup", proofId, steps: {} as Record<string, unknown>, contactedOrigins: [] as string[] };
const steps = evidence.steps as Record<string, unknown>;
let stage = "setup";
const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const didFromSecret = (secret: Buffer, context: string) =>
  `did:key:${bases.base58btc.encode(Uint8Array.from([0xed, 0x01, ...ed25519.getPublicKey(blake3(Buffer.concat([secret, Buffer.from(context)])))]))}`;

async function freePort(): Promise<number> {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(null) });
  const port = server.port; server.stop(true); return port;
}

let nodeChild: ChildProcess | undefined;
const servers: Array<{ stop(force?: boolean): void }> = [];
try {
  stage = "binary";
  if (sha256(nodeBinary) !== expectedNodeSha) throw new Error("node binary SHA-256 mismatch");
  evidence.nodeBinarySha256 = expectedNodeSha;
  evidence.headCommit = spawnSync("git", ["-C", worktree, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();

  stage = "loopback-listeners";
  const nodePort = await freePort();
  const nodeOrigin = `http://127.0.0.1:${nodePort}`;
  const registryHits: string[] = [];
  evidence.registryHits = registryHits;
  const registry = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => {
    registryHits.push(`${request.method} ${new URL(request.url).pathname.replace(/[^/]{24,}/g, "<id>")}`);
    return Response.json({ error: "location record not found" }, { status: 404 });
  } });
  servers.push(registry);
  const registryOrigin = registry.url.origin;

  // Node with a key-derived static identity, sqlite, telemetry off.
  const staticSecret = randomBytes(32);
  const expectedIdentity = { nodeDid: didFromSecret(staticSecret, "tinycloud/node/identity"), renewerDid: didFromSecret(staticSecret, "tinycloud/node/renewer/v1") };
  const configPath = join(privateDir, "tinycloud.toml");
  writeFileSync(configPath, `[default]\naddress = "127.0.0.1"\nport = ${nodePort}\nlog_level = "critical"\n\n[default.storage]\ndatadir = ${JSON.stringify(dataDir)}\ndatabase = ${JSON.stringify(`sqlite:${join(dataDir, "caps.db")}?mode=rwc`)}\n\n[default.keys]\ntype = "Static"\nsecret = ${JSON.stringify(staticSecret.toString("base64url"))}\n\n[default.telemetry]\nenabled = false\n\n[default.epoch_head_backfill]\nenabled = false\n`, { mode: 0o600 });
  stage = "node-start";
  const logFd = openSync(join(privateDir, "node.log"), "a", 0o600);
  nodeChild = spawn(nodeBinary, [], { cwd: privateDir, env: { PATH: "/usr/bin:/bin", HOME: home, TC_HOME: home, TMPDIR: tmp, TINYCLOUD_CONFIG_FILE: configPath, ROCKET_ADDRESS: "127.0.0.1", ROCKET_PORT: String(nodePort) }, stdio: ["ignore", logFd, logFd] });
  closeSync(logFd);
  let identity: { nodeDid: string; renewerDid: string; renewerPublicKey: string; renewerEpoch: number } | undefined;
  for (const deadline = Date.now() + 30_000; Date.now() < deadline && !identity;) {
    try {
      const response = await fetch(`${nodeOrigin}/.well-known/tinycloud/node-keys`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) identity = await response.json();
    } catch { await delay(250); }
  }
  if (!identity || identity.nodeDid !== expectedIdentity.nodeDid || identity.renewerDid !== expectedIdentity.renewerDid) throw new Error("node identity not ready or mismatched");

  stage = "network-guard";
  const allowed = new Set([nodeOrigin, registryOrigin]);
  const originalFetch = globalThis.fetch;
  let openkeyOrigin = "";
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!allowed.has(url.origin) && url.origin !== openkeyOrigin) throw new Error(`blocked non-loopback request to ${url.origin}`);
    (evidence.contactedOrigins as string[]).push(url.origin === nodeOrigin ? "node" : url.origin === registryOrigin ? "registry" : "openkey-stand-in");
    // The OpenKey/links stand-in is a loopback https listener with a throwaway self-signed certificate.
    return originalFetch(input, url.origin === openkeyOrigin ? { ...init, tls: { rejectUnauthorized: false } } as RequestInit : init);
  }) as typeof fetch;

  // Imports after HOME/TC_HOME are private.
  const { TinyCloudNode, NodeWasmBindings, PrivateKeySigner } = await import("@tinycloud/node-sdk");
  const { activateSessionWithHost, parseSignedSiweCacao } = await import("@tinycloud/sdk-core");
  const { encodeDagCbor } = await import(join(worktree, "packages/sdk-core/src/delegations/cacao.ts"));
  const { checkLinkRecord, signerFromJwk } = await import("@tinycloud/share-envelope/links");
  const { ProfileManager } = await import(join(worktree, "packages/cli/src/config/profiles.ts"));
  const { profilePath } = await import("@tinycloud/operations/state");
  const { acquireApprovalRequest } = await import(join(worktree, "packages/cli/src/auth/approval-request.ts"));
  const { refreshOpenKeySession } = await import(join(worktree, "packages/cli/src/commands/auth.ts"));
  const { relayPublicJwkOf } = await import(join(worktree, "packages/cli/src/auth/device-auth.ts"));

  stage = "owner-sign-in";
  const ownerKey = randomBytes(32).toString("hex");
  const owner = new TinyCloudNode({ privateKey: ownerKey, host: nodeOrigin, tinycloudRegistryUrl: registryOrigin, newUserHost: nodeOrigin,
    expectedNodeDid: identity.nodeDid, autoCreateSpace: true, autoBootstrapAccount: false, includeAccountRegistryPermissions: false,
    autoDiscoverLocalNode: false, sessionExpirationMs: 600_000, retryPolicy: { maxAttempts: 1 },
    manifest: { app_id: "xyz.tinycloud.cli-smoke", name: "Synthetic CLI renewal", space: "default", defaults: false, includePublicSpace: false, expiry: "10m",
      permissions: [{ service: "tinycloud.kv", path: "/", actions: ["get", "put", "list", "del", "metadata"] }] } });
  await owner.signIn();
  const signer = new PrivateKeySigner(ownerKey);
  const address = await signer.getAddress();
  const ownerDid = `did:pkh:eip155:1:${address}`;
  steps.ownerSpace = owner.spaceId;

  stage = "openkey-stand-in";
  const wasm = new NodeWasmBindings();
  const key = JSON.parse(wasm.createSessionManager().jwk("default")!);
  const did = signerFromJwk(key).did;
  let approved: { resultRef: string; expiresAt: string; relay: unknown } | undefined;
  let originalEndMs = 0; let leaseEndMs = 0;
  const approve = async () => {
    const pending = JSON.parse(readFileSync(join(profilePath("smoke"), "approval-pending.json"), "utf8"))[0];
    const request = pending.request;
    if (!request.renewal || request.renewal.leaseLifetimeSeconds !== 1200) throw new Error("request did not carry the renewal ask");
    const spaces = new Set(request.permissions.map((entry: { space: string }) => entry.space));
    if (spaces.size !== 1) throw new Error("expected one space");
    const spaceId = [...spaces][0] as string;
    const abilities: Record<string, Record<string, string[]>> = {};
    for (const entry of request.permissions) (abilities[entry.service.replace("tinycloud.", "")] ??= {})[entry.path] = entry.actions;
    originalEndMs = Date.now() + 955_000;
    const prepared = wasm.prepareSession({ abilities, address, chainId: 1, domain: "openkey.local.test", spaceId, jwk: key,
      issuedAt: new Date(Date.now() - 1000).toISOString(), expirationTime: new Date(originalEndMs).toISOString() });
    const signature = await signer.signMessage(prepared.siwe);
    const signed = wasm.completeSessionSetup({ ...prepared, signature });
    if (!(await activateSessionWithHost(nodeOrigin, signed.delegationHeader)).success) throw new Error("original admission refused");
    const original = await parseSignedSiweCacao(signed.delegationHeader.Authorization.replace(/^Bearer\s+/i, ""), signed.delegationCid);
    const target = `urn:cid:${original.cid}`;
    const issuedAt = new Date(Date.now() - 1000).toISOString();
    const approvedAt = new Date().toISOString();
    leaseEndMs = Date.now() + 1_150_000;
    const leaseEnd = new Date(leaseEndMs).toISOString();
    const statement = `I further authorize the stated URI to perform the following actions on my behalf: (1) 'tinycloud.delegation': 'renew' for '${target}'.`;
    const resources = [`urn:recap:${Buffer.from(JSON.stringify({ att: { [target]: { "tinycloud.delegation/renew": [{}] } }, prf: [] })).toString("base64url")}`];
    const nonce = randomBytes(16).toString("hex");
    const message = new SiweMessage({ domain: "localhost", address, uri: identity!.renewerDid, version: "1", chainId: 1, nonce, issuedAt, expirationTime: leaseEnd, statement, resources }).prepareMessage();
    const leaseSignature = await signer.signMessage(message);
    const leaseAuthorization = Buffer.from(encodeDagCbor({ h: { t: "eip4361" }, p: { domain: "localhost", iss: original.issuer, aud: identity!.renewerDid, version: 1, nonce, iat: issuedAt, exp: leaseEnd, statement, resources },
      s: { t: "eip191", s: new Uint8Array(Buffer.from(leaseSignature.slice(2), "hex")) } })).toString("base64url");
    const lease = await parseSignedSiweCacao(leaseAuthorization);
    // node-keys may advertise more than the receipt's strict identity schema carries.
    const nodeIdentity = { nodeDid: identity!.nodeDid, renewerDid: identity!.renewerDid, renewerPublicKey: identity!.renewerPublicKey, renewerEpoch: identity!.renewerEpoch };
    const renewal = { version: 1, approvedAt, approvedLeaseLifetimeSeconds: 1200, receipt: { originalCid: original.cid, leaseCid: lease.cid, leaseAuthorization, leaseExpiresAt: leaseEnd, leaseGeneration: 1, nodeIdentity } };
    const delegation = { ...signed, jwk: { kty: key.kty, crv: key.crv, x: key.x }, verificationMethod: did, address, chainId: 1, spaceId, ownerDid, siwe: prepared.siwe, signature };
    const plaintext = { resultVersion: 1, requestId: pending.requestId, requestDigest: pending.bodyCid, requesterDid: request.issuer, ownerDid, targetDid: request.targetDid,
      delegationExpiresAt: new Date(originalEndMs).toISOString(), delegation, renewalChoice: "leased", renewal };
    const recipient = request.resultEncryptionPublicJwk;
    const ephemeral = createECDH("prime256v1"); ephemeral.generateKeys();
    const shared = ephemeral.computeSecret(Buffer.concat([Buffer.from([4]), Buffer.from(recipient.x, "base64url"), Buffer.from(recipient.y, "base64url")]));
    const extracted = createHmac("sha256", Buffer.from(pending.requestId)).update(shared).digest();
    const encryptionKey = createHmac("sha256", extracted).update("openkey-device-relay-v1").update(Buffer.from([1])).digest();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv); cipher.setAAD(Buffer.from(pending.requestId));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(plaintext), "utf8"), cipher.final(), cipher.getAuthTag()]);
    approved = { resultRef: randomBytes(24).toString("base64url"), expiresAt: new Date(Date.now() + 600_000).toISOString(),
      relay: { version: 1, algorithm: "ECDH-P256-A256GCM", ephemeralPublicJwk: relayPublicJwkOf(ephemeral), nonce: iv.toString("base64url"), ciphertext: ciphertext.toString("base64url") } };
    steps.originalCid = original.cid; steps.leaseCid = lease.cid;
    steps.originalEnd = new Date(originalEndMs).toISOString(); steps.leaseEnd = leaseEnd;
  };
  // The links API must be an https origin: a loopback listener with a throwaway self-signed certificate.
  const certDir = join(privateDir, "tls");
  mkdirSync(certDir, { recursive: true, mode: 0o700 });
  const tlsGen = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
    "-keyout", join(certDir, "key.pem"), "-out", join(certDir, "cert.pem"), "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-days", "1"], { encoding: "utf8" });
  if (tlsGen.status !== 0) throw new Error("could not create the local test certificate");
  const openkey = Bun.serve({ hostname: "127.0.0.1", port: 0,
    tls: { cert: readFileSync(join(certDir, "cert.pem"), "utf8"), key: readFileSync(join(certDir, "key.pem"), "utf8") }, async fetch(request) {
    const path = new URL(request.url).pathname;
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    if (path === "/v1/links") {
      const checked = await checkLinkRecord(body, Date.now());
      return Response.json({ id: Array.from(randomBytes(26), (byte) => String.fromCharCode(97 + byte % 26)).join(""), expiresAt: checked.header.expiresAt }, { status: 201 });
    }
    if (path.endsWith("/result")) { if (!approved) await approve(); return Response.json({ resultRef: approved!.resultRef, expiresAt: approved!.expiresAt }); }
    if (path.endsWith("/fetch")) return Response.json({ requestId: body.requestId, bodyCid: body.bodyCid, resultRef: approved!.resultRef, expiresAt: approved!.expiresAt, relay: approved!.relay });
    if (path.endsWith("/ack")) { steps.acknowledged = true; return Response.json({ ackId: body.ackId, status: "acknowledged" }); }
    return new Response(null, { status: 404 });
  } });
  servers.push(openkey);
  openkeyOrigin = `https://127.0.0.1:${openkey.port}`;
  for (const [name, value] of Object.entries({ TC_LINKS_API_ORIGIN: openkeyOrigin, TC_OPENKEY_HOST: openkeyOrigin, TC_OPENKEY_API_HOST: openkeyOrigin, TC_REGISTRY_URL: registryOrigin })) process.env[name] = value;

  stage = "cli-login";
  await ProfileManager.setProfile("smoke", { name: "smoke", did, sessionDid: did, ownerDid, host: nodeOrigin, tinycloudRegistryUrl: registryOrigin, chainId: 1,
    spaceName: "default", createdAt: new Date().toISOString(), authMethod: "openkey", posture: "owner-openkey", openkeyHost: openkeyOrigin });
  await ProfileManager.setKey("smoke", key);
  await refreshOpenKeySession("smoke", nodeOrigin, { expiry: "16m", noPopup: true,
    openKeyAcquisition: (requestDid: string, options: Record<string, unknown>) =>
      acquireApprovalRequest(requestDid, { ...options, openkeyApiHost: openkeyOrigin, renewalLeaseSeconds: 1200, onApprovalRequest: () => {} }) });
  const saved = JSON.parse(readFileSync(join(profilePath("smoke"), "session.json"), "utf8"));
  steps.sessionSavedWithLease = saved.renewal?.receipt?.leaseCid === steps.leaseCid;
  if (!steps.sessionSavedWithLease) throw new Error("session was saved without its lease");
  const leaseRows = () => { const { Database } = require("bun:sqlite"); const db = new Database(join(dataDir, "caps.db"), { readonly: true });
    try { return { leases: db.query("SELECT count(*) AS n FROM renewal_lease").get().n, stamps: db.query("SELECT count(*) AS n FROM renewal_stamp").get().n }; } finally { db.close(); } };
  steps.rowsAfterLogin = leaseRows();

  // Async: the registry and OpenKey stand-ins live in this process and must keep answering while the child runs.
  const cli = async (...args: string[]) => {
    const child = Bun.spawn(["node", join(worktree, "packages/cli/dist/index.js"), "--profile", "smoke", ...args], {
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, TC_HOME: tcHome, TMPDIR: tmp, TC_NO_POPUP: "1", TC_AUTH_NO_POPUP: "1", TC_REGISTRY_URL: registryOrigin,
        TC_LINKS_API_ORIGIN: openkeyOrigin, TC_OPENKEY_HOST: openkeyOrigin, TC_OPENKEY_API_HOST: openkeyOrigin },
      stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const timer = setTimeout(() => child.kill(), 120_000);
    const [stdout, stderr, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    clearTimeout(timer);
    return { status, stdout, stderrHead: stderr.slice(0, 300) };
  };
  const sessionState = async () => { try { return JSON.parse((await cli("auth", "status", "--json")).stdout).session?.state; } catch { return "unparsed"; } };

  stage = "cli-put-original-live";
  const put = await cli("kv", "put", "renewal-proof", "cli-renewed");
  steps.putWhileOriginalLive = put.status;
  if (put.status !== 0) throw new Error(`kv put failed: ${put.stderrHead}`);
  steps.stateWhileOriginalLive = await sessionState();

  stage = "wait-original-expiry";
  await delay(Math.max(0, originalEndMs - Date.now() + 5_000));
  steps.rowsAfterOriginalExpiry = leaseRows();
  stage = "cli-get-after-original-expiry";
  const get = await cli("kv", "get", "renewal-proof");
  steps.getAfterOriginalExpiry = { status: get.status, valueMatches: get.stdout.includes("cli-renewed") };
  if (get.status !== 0 || !get.stdout.includes("cli-renewed")) throw new Error(`renewed read failed: ${get.stderrHead}`);
  steps.stateAfterOriginalExpiry = await sessionState();

  stage = "wait-lease-expiry";
  await delay(Math.max(0, leaseEndMs - Date.now() + 5_000));
  stage = "cli-get-after-lease-expiry";
  const refused = await cli("kv", "get", "renewal-proof");
  steps.getAfterLeaseExpiry = { status: refused.status, valueReturned: refused.stdout.includes("cli-renewed") };
  if (refused.status === 0 || refused.stdout.includes("cli-renewed")) throw new Error("read after lease end was accepted");
  steps.stateAfterLeaseExpiry = await sessionState();
  steps.finalRows = leaseRows();
  evidence.result = "PASS"; stage = "complete";
} catch (error) {
  evidence.errorName = error instanceof Error ? error.name : "Error";
  evidence.errorMessage = error instanceof Error ? error.message.replace(/[A-Za-z0-9_\-]{60,}/g, "[redacted]").slice(0, 400) : String(error);
} finally {
  evidence.stage = stage;
  evidence.contactedOrigins = [...new Set(evidence.contactedOrigins as string[])];
  for (const server of servers) server.stop(true);
  if (nodeChild && nodeChild.exitCode === null) { nodeChild.kill("SIGTERM"); await Promise.race([once(nodeChild, "exit"), delay(10_000)]); if (nodeChild.exitCode === null) nodeChild.kill("SIGKILL"); }
  writeFileSync(join(root, "evidence.json.tmp"), `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
  renameSync(join(root, "evidence.json.tmp"), join(root, "evidence.json"));
  rmSync(privateDir, { recursive: true, force: true });
  console.log(JSON.stringify({ result: evidence.result, stage, evidence: join(root, "evidence.json") }));
  process.exit(evidence.result === "PASS" ? 0 : 1);
}
