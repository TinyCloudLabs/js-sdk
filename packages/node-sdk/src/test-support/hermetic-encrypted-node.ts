import { ed25519 } from "@noble/curves/ed25519";
import { bases } from "multiformats/basics";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Cbor } from "ox";
import { SiweMessage } from "@tinycloud/sdk-core";
import {
  canonicalHashHex,
  REGISTRY_NOT_FOUND_BODY,
  canonicalizeEncryptionJson,
  canonicalSignedResponse,
  extractRecapAttenuations,
  parsePkhDid,
  principalDidEquals,
  verifyDidKeyEd25519Signature,
  verifyEip191MessageSignature,
  type DecryptRequestBody,
  type DecryptResponseBody,
  type InlineEncryptedEnvelope,
  type NetworkDescriptor,
  type PermissionEntry,
  type SignStrategy,
  type TinyCloudSession,
} from "@tinycloud/sdk-core";
import {
  KEY_WRAP_V3_ALG,
  NETWORK_KEY_ATTESTATION_TYPE,
  isKeyWrapV3,
  keyWrapV3KemPublicKey,
  openKeyV3,
  readKeyWrapV3,
  sealKeyV3,
  type NetworkKeyAttestation,
} from "@tinycloud/sdk-services/encryption/key-wrap-v3";

import { type ValidatedRuntimeDelegation } from "../delegation";
import { NodeWasmBindings } from "../NodeWasmBindings";
import { PrivateKeySigner } from "../signers/PrivateKeySigner";
import { decodeAuthorizationBytes, TinyCloudNode } from "../TinyCloudNode";

const OWNER_PRIVATE_KEY = "1".padStart(64, "0");
const DELEGATE_PRIVATE_KEY = "2".padStart(64, "0");
const ROTATED_DELEGATE_PRIVATE_KEY = "3".padStart(64, "0");
const OWNER_CHAIN_ID = 1;
const SECRET_PATH = "vault/secrets/HERMETIC_DELEGATION_CANARY";
const PLAINTEXT = "hermetic encrypted delegation proof";
/** The canary secret's own key, as `resolveSecretPath` derives it. */
const SECRET_KEY_PATH = "secrets/hermetic_delegation_canary";

type CompactPayload = {
  iss?: string;
  aud?: string;
  att?: Record<string, Record<string, unknown>>;
  prf?: string[];
};

type CacaoActivation = {
  h?: { t?: unknown };
  p?: {
    aud?: unknown;
    domain?: unknown;
    exp?: unknown;
    iat?: unknown;
    iss?: unknown;
    nbf?: unknown;
    nonce?: unknown;
    requestId?: unknown;
    resources?: unknown;
    statement?: unknown;
    version?: unknown;
  };
  s?: { s?: unknown; t?: unknown };
};

function verifiedCompactPayload(authorization: string): CompactPayload {
  const compact = authorization.replace(/^Bearer /i, "");
  const parts = compact.split(".");
  if (parts.length !== 3) {
    throw new Error("loopback expected a compact UCAN authorization");
  }
  const payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as CompactPayload;
  const issuer = payload.iss?.split("#", 1)[0];
  if (!issuer?.startsWith("did:key:")) throw new Error("loopback expected a did:key invocation issuer");
  if (!verifyDidKeyEd25519Signature(
    issuer,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    Uint8Array.from(Buffer.from(parts[2]!, "base64url")),
  )) {
    throw new Error("loopback rejected an invalid UCAN signature");
  }
  return payload;
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(Buffer.from(value, "base64"));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The attested ML-KEM-768 half a v3 network or named key publishes (TC-2518), signed by the node's Ed25519 key. */
function attestedNetworkKeyFields(input: {
  networkId: string;
  keyPath?: string;
  keyVersion: number;
  x25519PublicKey: Uint8Array;
  kemPublicKey: Uint8Array;
  nodeId: string;
  nodePrivateKey: Uint8Array;
}): Pick<NetworkDescriptor, "publicKemKey" | "publicKemKeyHash" | "keyAttestation"> {
  const publicKemKeyHash = sha256Hex(input.kemPublicKey);
  const unsigned = {
    type: NETWORK_KEY_ATTESTATION_TYPE,
    networkId: input.networkId,
    ...(input.keyPath !== undefined ? { keyPath: input.keyPath } : {}),
    keyVersion: input.keyVersion,
    alg: KEY_WRAP_V3_ALG,
    publicEncryptionKeyHash: sha256Hex(input.x25519PublicKey),
    publicKemKeyHash,
    nodeId: input.nodeId,
  };
  const keyAttestation: NetworkKeyAttestation = {
    ...unsigned,
    nodeSignature: base64(ed25519.sign(
      new TextEncoder().encode(canonicalizeEncryptionJson(unsigned)),
      input.nodePrivateKey,
    )),
  };
  return { publicKemKey: base64(input.kemPublicKey), publicKemKeyHash, keyAttestation };
}

function didKeyFromPublicKey(publicKey: Uint8Array): string {
  return `did:key:${bases.base58btc.encode(
    concat(Uint8Array.of(0xed, 0x01), publicKey),
  )}`;
}

function hasExactCapability(
  payload: CompactPayload,
  resource: string,
  action: string,
  delegationCids: ReadonlySet<string>,
): boolean {
  return (
    payload.att?.[resource]?.[action] !== undefined &&
    payload.prf?.some((cid) => delegationCids.has(cid)) === true
  );
}

/** One HTTP request the loopback node received; the Authorization value is kept only as its hash. */
export interface HermeticRequestRecord {
  readonly method: string;
  readonly path: string;
  readonly authorizationSha256?: string;
}

/** One capability a verified `/invoke` invocation exercised, as decoded to authorize it. */
export interface HermeticInvocationRecord {
  readonly service: string;
  readonly action: string;
  readonly space: string;
  readonly path: string;
}

/** SHA-256 (hex) of an Authorization header value, as {@link HermeticRequestRecord} records it. */
export function hermeticAuthorizationSha256(authorization: string): string {
  return createHash("sha256").update(authorization).digest("hex");
}

class LoopbackEncryptedNode {
  readonly wasm = new NodeWasmBindings();
  readonly nodePrivateKey: Uint8Array;
  readonly nodeId: string;
  readonly networkKeyPair: { publicKey: Uint8Array; privateKey: Uint8Array };
  readonly networkKemSeed: Uint8Array;
  readonly networkKemPublicKey: Uint8Array;
  readonly activations = new Set<string>();
  readonly rejectedActivationCids = new Set<string>();
  readonly observed = {
    signingIssuers: [] as string[],
    signedDelegation: false,
    signedInvocation: false,
    delegatedKvRead: false,
    delegatedDecrypt: false,
    delegatedKvResources: [] as string[],
    delegations: 0,
    delegationAttempts: 0,
    revocations: 0,
    revokedInvocations: 0,
    kvReads: 0,
    kvWrites: 0,
  };

  readonly requestLog: HermeticRequestRecord[] = [];
  readonly invocationLog: HermeticInvocationRecord[] = [];

  private readonly server: Server;
  private readonly listening: Promise<void>;
  private envelope?: InlineEncryptedEnvelope;
  private spaceId?: string;
  private networkId?: string;
  private readonly delegationCids = new Set<string>();
  private readonly revokedDelegationCids = new Set<string>();
  private readonly kvData = new Map<string, Map<string, unknown>>();
  private readonly spaceListProofCids = new Set<string>();
  private ownedSpaces: { id: string; name: string; owner: string }[] = [];
  private secretPresent = true;
  /** The key path this node serves `decrypt` for over `/invoke`, when the secret is sealed to its own key. */
  private namedKeyPath?: string;
  private refuseRootRawCidAuthority = false;
  private browserCredentialBoundary?: {
    ownerDid: string;
    credentialsSpaceId: string;
    session?: { audience: string; authorization: string; proofCid: string };
  };
  // Fault injection for `tc secrets wait` tests (TC-834).
  private delegateFailureStatus: number | null = null;
  private readonly deniedKvReadPaths = new Set<string>();
  private stallMatch: ((invocation: HermeticInvocationRecord) => boolean) | null = null;
  private readonly stalledResponses = new WeakSet<Response>();
  /** Compact grants activated through `/delegate`; they authorize their audience's invocations. */
  private readonly activatedGrants: CompactPayload[] = [];

  constructor(input: { nodePrivateKey?: Uint8Array; networkSeed?: Uint8Array; networkKemSeed?: Uint8Array } = {}) {
    this.nodePrivateKey = input.nodePrivateKey ?? new Uint8Array(32).fill(17);
    this.nodeId = didKeyFromPublicKey(ed25519.getPublicKey(this.nodePrivateKey));
    this.networkKeyPair = this.wasm.vault_x25519_from_seed(
      input.networkSeed ?? new Uint8Array(32).fill(23),
    );
    this.networkKemSeed = input.networkKemSeed ?? new Uint8Array(64).fill(29);
    this.networkKemPublicKey = keyWrapV3KemPublicKey(this.networkKemSeed);
    this.server = createServer(async (incoming, outgoing) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks);
        const authorization = incoming.headers.authorization;
        this.requestLog.push({
          method: incoming.method ?? "GET",
          path: new URL(incoming.url ?? "/", "http://loopback").pathname,
          ...(typeof authorization === "string"
            ? { authorizationSha256: hermeticAuthorizationSha256(authorization) }
            : {}),
        });
        const request = new Request(
          new URL(incoming.url ?? "/", this.host),
          {
            method: incoming.method,
            headers: incoming.headers as HeadersInit,
            ...(body.length > 0 ? { body } : {}),
          },
        );
        const response = await this.handle(request);
        if (this.stalledResponses.has(response)) {
          // A 404 whose body never finishes: headers and a first chunk only.
          outgoing.writeHead(404, { "content-type": "text/plain", "content-length": "64" });
          outgoing.write("not");
          return;
        }
        outgoing.statusCode = response.status;
        // The native-bearer browser smoke loads Share from a distinct local
        // origin. Keep this fixture deliberately narrow: it only permits the
        // caller's Origin and exposes no credentials.
        const origin = incoming.headers.origin;
        if (typeof origin === "string") {
          outgoing.setHeader("access-control-allow-origin", origin);
          outgoing.setHeader("vary", "Origin");
          outgoing.setHeader("access-control-allow-headers", "authorization, content-type");
          outgoing.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
        }
        response.headers.forEach((value, name) => outgoing.setHeader(name, value));
        outgoing.end(Buffer.from(await response.arrayBuffer()));
      } catch (cause) {
        outgoing.statusCode = 500;
        outgoing.end(cause instanceof Error ? cause.message : "loopback failure");
      }
    });
    this.listening = new Promise((resolve, reject) => {
      this.server.once("listening", resolve);
      this.server.once("error", reject);
    });
    this.server.listen(0, "127.0.0.1");
  }

  get host(): string {
    const address = this.server.address() as AddressInfo | null;
    if (address === null) throw new Error("loopback encrypted node is not listening");
    return `http://127.0.0.1:${address.port}`;
  }

  async ready(): Promise<void> {
    await this.listening;
  }

  configure(input: {
    spaceId: string;
    networkId: string;
    delegationCid: string;
    envelope: InlineEncryptedEnvelope;
  }): void {
    this.spaceId = input.spaceId;
    this.networkId = input.networkId;
    this.delegationCids.add(input.delegationCid);
    this.envelope = input.envelope;
  }

  /** Serve named-key `decrypt` for this key path and list the named-keys feature on `/info`. */
  serveNamedKey(keyPath: string): void {
    this.namedKeyPath = keyPath;
  }

  configureNetwork(spaceId: string, networkId: string): void {
    this.spaceId = spaceId;
    this.networkId = networkId;
  }

  configureKv(spaceId: string, entries: Readonly<Record<string, unknown>>): void {
    this.kvData.set(spaceId.toLowerCase(), new Map(Object.entries(entries)));
  }

  provisionKv(spaceId: string): void {
    this.kvData.set(spaceId.toLowerCase(), new Map());
  }

  allowInvocationProof(cid: string, options: { spaceList?: boolean } = {}): void {
    this.delegationCids.add(cid);
    if (options.spaceList) this.spaceListProofCids.add(cid);
  }

  configureOwnedSpaces(spaces: readonly { id: string; name: string; owner: string }[]): void {
    this.ownedSpaces = [...spaces];
  }

  configureBrowserCredentialBoundary(ownerDid: string, credentialsSpaceId: string): void {
    this.browserCredentialBoundary = {
      ownerDid,
      credentialsSpaceId: credentialsSpaceId.toLowerCase(),
    };
  }

  setSecretPresent(value: boolean): void {
    this.secretPresent = value;
  }

  rejectActivation(cid: string): void {
    this.rejectedActivationCids.add(cid);
  }
  /** Emulate the node's refusal of raw-CID authority without a parent delegation. */
  rejectRootRawCidActivations(refuse: boolean): void {
    this.refuseRootRawCidAuthority = refuse;
  }

  /**
   * Answer every `/delegate` with `status` (`null` restores normal activation).
   * Grants activated so far are forgotten, as by a node that never registered
   * them, so the next activation decides whether a stored grant authorizes.
   */
  failDelegate(status: number | null): void {
    this.delegateFailureStatus = status;
    this.activatedGrants.length = 0;
  }

  /** Refuse (403) `kv/get` invocations on exactly these KV paths. */
  denyKvReads(paths: readonly string[]): void {
    this.deniedKvReadPaths.clear();
    for (const path of paths) this.deniedKvReadPaths.add(path);
  }

  /** Stall matching `/invoke` requests: a 404 status whose body never ends (`null` disables). */
  stallInvocations(match: ((invocation: HermeticInvocationRecord) => boolean) | null): void {
    this.stallMatch = match;
  }

  /**
   * Whether the invocation claims `action` on `resource` and an activated
   * compact grant to the invoker covers it (exactly or as a path prefix), as
   * a node resolves a session key's authority from the grants delegated to it.
   */
  private authorizedByActivatedGrant(payload: CompactPayload, resource: string, action: string): boolean {
    const invoker = payload.iss?.split("#", 1)[0];
    if (invoker === undefined || payload.att?.[resource]?.[action] === undefined) return false;
    return this.activatedGrants.some((grant) =>
      grant.aud?.split("#", 1)[0] === invoker &&
      Object.entries(grant.att ?? {}).some(([granted, actions]) =>
        actions[action] !== undefined &&
        (granted === resource || resource.startsWith(granted.endsWith("/") ? granted : `${granted}/`))
      )
    );
  }

  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  private cidForAuthorization(authorization: string): string {
    const compact = authorization.replace(/^Bearer /i, "");
    return this.wasm.computeCid(
      compact.split(".").length === 3
        ? new TextEncoder().encode(compact)
        : decodeAuthorizationBytes(authorization),
      0x55n,
    );
  }

  private async activateBrowserSession(authorization: string): Promise<void> {
    const boundary = this.browserCredentialBoundary;
    if (!boundary) return;

    const cacao = Cbor.decode<CacaoActivation>(decodeAuthorizationBytes(authorization));
    const payload = cacao.p;
    const signature = cacao.s?.s;
    if (
      cacao.h?.t !== "eip4361" || cacao.s?.t !== "eip191" ||
      !payload || typeof payload.aud !== "string" ||
      typeof payload.domain !== "string" || typeof payload.iat !== "string" ||
      typeof payload.iss !== "string" || typeof payload.nonce !== "string" ||
      typeof payload.version !== "number" || !(signature instanceof Uint8Array) ||
      !payload.aud.startsWith("did:key:") ||
      !principalDidEquals(payload.iss, boundary.ownerDid)
    ) {
      throw new Error("loopback rejected an invalid browser Cacao activation");
    }
    const owner = parsePkhDid(payload.iss);
    if (!owner) throw new Error("loopback expected a did:pkh browser owner");
    const resources = payload.resources;
    if (!Array.isArray(resources) || resources.some((resource) => typeof resource !== "string")) {
      throw new Error("loopback rejected malformed browser Cacao resources");
    }
    const siwe = new SiweMessage({
      domain: payload.domain,
      address: owner.address,
      uri: payload.aud,
      version: String(payload.version),
      chainId: owner.chainId,
      nonce: payload.nonce,
      issuedAt: payload.iat,
      ...(typeof payload.exp === "string" ? { expirationTime: payload.exp } : {}),
      ...(typeof payload.nbf === "string" ? { notBefore: payload.nbf } : {}),
      ...(typeof payload.requestId === "string" ? { requestId: payload.requestId } : {}),
      ...(typeof payload.statement === "string" ? { statement: payload.statement } : {}),
      resources: resources as string[],
    });
    const signatureHex = `0x${Buffer.from(signature).toString("hex")}`;
    if (!await verifyEip191MessageSignature(siwe.prepareMessage(), signatureHex, owner.address)) {
      throw new Error("loopback rejected an invalid browser Cacao signature");
    }
    if (payload.exp !== undefined && Date.parse(String(payload.exp)) <= Date.now()) {
      throw new Error("loopback rejected an expired browser Cacao activation");
    }
    const recap = this.wasm.parseVerifiedRecapFromSiwe(siwe.prepareMessage());
    if (!recap.some((entry: { space: string }) =>
      entry.space.toLowerCase() === boundary.credentialsSpaceId
    )) {
      throw new Error("loopback rejected a browser activation without credentials authority");
    }
    boundary.session = {
      audience: payload.aud,
      authorization,
      proofCid: this.cidForAuthorization(authorization),
    };
  }

  /** Reject only a valid owner-signed CACAO granting raw-CID revoke without a UCAN parent. */
  private async hasRootRawCidRevocation(authorization: string): Promise<boolean> {
    const cacao = Cbor.decode<CacaoActivation>(decodeAuthorizationBytes(authorization));
    const payload = cacao.p;
    const signature = cacao.s?.s;
    if (
      cacao.h?.t !== "eip4361" || cacao.s?.t !== "eip191" ||
      !payload || typeof payload.aud !== "string" || typeof payload.domain !== "string" ||
      typeof payload.iat !== "string" || typeof payload.iss !== "string" ||
      typeof payload.nonce !== "string" || typeof payload.version !== "number" ||
      !(signature instanceof Uint8Array) || !Array.isArray(payload.resources) ||
      payload.resources.some((resource) => typeof resource !== "string")
    ) return false;
    const owner = parsePkhDid(payload.iss);
    if (!owner) return false;
    const siwe = new SiweMessage({
      domain: payload.domain,
      address: owner.address,
      uri: payload.aud,
      version: String(payload.version),
      chainId: owner.chainId,
      nonce: payload.nonce,
      issuedAt: payload.iat,
      ...(typeof payload.exp === "string" ? { expirationTime: payload.exp } : {}),
      ...(typeof payload.nbf === "string" ? { notBefore: payload.nbf } : {}),
      ...(typeof payload.requestId === "string" ? { requestId: payload.requestId } : {}),
      ...(typeof payload.statement === "string" ? { statement: payload.statement } : {}),
      resources: payload.resources as string[],
    });
    const message = siwe.prepareMessage();
    if (!await verifyEip191MessageSignature(
      message,
      `0x${Buffer.from(signature).toString("hex")}`,
      owner.address,
    )) return false;
    return Object.entries(extractRecapAttenuations(message)).some(([resource, actions]) =>
      resource.startsWith("urn:cid:") &&
      Object.prototype.hasOwnProperty.call(actions, "tinycloud.delegation/revoke")
    );
  }

  private targetsBrowserCredentials(payload: CompactPayload): boolean {
    const credentialsSpaceId = this.browserCredentialBoundary?.credentialsSpaceId;
    if (!credentialsSpaceId) return false;
    return Object.entries(payload.att ?? {}).some(([resource, actions]) =>
      (resource.toLowerCase() === `${credentialsSpaceId}/kv` ||
        resource.toLowerCase().startsWith(`${credentialsSpaceId}/kv/`)) &&
      Object.keys(actions).some((action) => action.startsWith("tinycloud.kv/"))
    );
  }

  private matchesBrowserSession(payload: CompactPayload): boolean {
    const session = this.browserCredentialBoundary?.session;
    return session !== undefined && typeof payload.iss === "string" &&
      principalDidEquals(payload.iss, session.audience) &&
      payload.prf?.includes(session.proofCid) === true;
  }

  async unrelatedBrowserInvocationStatus(): Promise<number> {
    const boundary = this.browserCredentialBoundary;
    const session = boundary?.session;
    if (!boundary || !session) throw new Error("browser session is not activated");
    const manager = this.wasm.createSessionManager();
    const keyId = manager.createSessionKey("unrelated-browser-invocation");
    const headers = this.wasm.invokeAny({
      delegationHeader: { Authorization: session.authorization },
      delegationCid: session.proofCid,
      jwk: JSON.parse(manager.jwk(keyId)!),
      spaceId: boundary.credentialsSpaceId,
      verificationMethod: manager.getDID(keyId),
    }, [{
      spaceId: boundary.credentialsSpaceId,
      service: "kv",
      path: "v1/unrelated",
      action: "tinycloud.kv/get",
    }], undefined);
    const payload = verifiedCompactPayload(headers.Authorization);
    if (
      typeof payload.iss !== "string" ||
      principalDidEquals(payload.iss, session.audience) ||
      payload.prf?.includes(session.proofCid) !== true
    ) {
      throw new Error("failed to construct the unrelated proof-bound invocation");
    }
    return (await fetch(`${this.host}/invoke`, { method: "POST", headers })).status;
  }

  private json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }

  private descriptor(): NetworkDescriptor {
    if (!this.networkId) throw new Error("loopback network is not configured");
    return {
      networkId: this.networkId,
      ownerDid: this.networkId.split(":").slice(3, -1).join(":"),
      name: "default",
      members: [{ nodeId: this.nodeId, role: "primary" }],
      threshold: { n: 1, t: 1 },
      state: "active",
      publicEncryptionKey: base64(this.networkKeyPair.publicKey),
      alg: KEY_WRAP_V3_ALG,
      keyVersion: 1,
      ...this.attestedKeyFields(),
      keyBackend: "local-one-of-one",
      createdAt: "2026-07-14T00:00:00.000Z",
      updatedAt: "2026-07-14T00:00:00.000Z",
    };
  }

  /** The descriptor's attested ML-KEM-768 half for this loopback node's network or named key. */
  attestedKeyFields(keyPath?: string): Pick<NetworkDescriptor, "publicKemKey" | "publicKemKeyHash" | "keyAttestation"> {
    if (!this.networkId) throw new Error("loopback network is not configured");
    return attestedNetworkKeyFields({
      networkId: this.networkId,
      ...(keyPath !== undefined ? { keyPath } : {}),
      keyVersion: 1,
      x25519PublicKey: this.networkKeyPair.publicKey,
      kemPublicKey: this.networkKemPublicKey,
      nodeId: this.nodeId,
      nodePrivateKey: this.nodePrivateKey,
    });
  }

  private assertConfigured(): asserts this is this & {
    envelope: InlineEncryptedEnvelope;
    spaceId: string;
    networkId: string;
  } {
    if (!this.envelope || !this.spaceId || !this.networkId || this.delegationCids.size === 0) {
      throw new Error("loopback encrypted node is not configured");
    }
  }

  private unwrapForNetwork(body: DecryptRequestBody): Uint8Array {
    const sealed = fromBase64(body.encryptedSymmetricKey);
    if (isKeyWrapV3(sealed)) {
      const { header } = readKeyWrapV3(sealed);
      return openKeyV3(
        { x25519PrivateKey: this.networkKeyPair.privateKey, kemSeed: this.networkKemSeed },
        sealed,
        {
          purpose: "network-key",
          networkId: body.networkId,
          keyPath: body.keyPath ?? "",
          keyVersion: body.keyVersion,
          metadata: header.metadata,
        },
      );
    }
    const ephemeralPublicKey = sealed.slice(0, 32);
    const ciphertext = sealed.slice(32);
    if (ciphertext[0] !== 0x01) {
      throw new Error("loopback expected a node-sdk sealed-box ciphertext");
    }
    const shared = this.wasm.vault_x25519_dh(
      this.networkKeyPair.privateKey,
      ephemeralPublicKey,
    );
    return this.wasm.vault_decrypt(shared, ciphertext.slice(1));
  }

  private wrapForReceiver(
    receiverPublicKey: Uint8Array,
    symmetricKey: Uint8Array,
  ): Uint8Array {
    const ephemeral = this.wasm.vault_x25519_from_seed(this.wasm.vault_random_bytes(32));
    const shared = this.wasm.vault_x25519_dh(
      ephemeral.privateKey,
      receiverPublicKey,
    );
    const ciphertext = this.wasm.vault_encrypt(shared, symmetricKey);
    return concat(ephemeral.publicKey, Uint8Array.of(0x01), ciphertext);
  }

  /**
   * Named-key `decrypt` over `/invoke`: the invocation must carry decrypt on
   * exactly the secret's key. The fixture's key shares the network key pair.
   */
  private async decryptWithNamedKey(
    request: Request,
    authorization: string,
    payload: CompactPayload,
  ): Promise<Response> {
    this.assertConfigured();
    if (payload.iss) this.observed.signingIssuers.push(payload.iss);
    const bodyText = await request.text();
    const body = JSON.parse(bodyText) as DecryptRequestBody & { keyPath?: string };
    if (canonicalizeEncryptionJson(body) !== bodyText) {
      return new Response("non-canonical decrypt body", { status: 400 });
    }
    if (payload.prf?.some((cid) => this.revokedDelegationCids.has(cid))) {
      this.observed.revokedInvocations += 1;
      return new Response("delegation has been revoked", { status: 403 });
    }
    const keyResource = `${this.networkId}/${this.namedKeyPath}`;
    if (
      body.networkId !== this.networkId ||
      body.keyPath !== this.namedKeyPath ||
      !hasExactCapability(payload, keyResource, "tinycloud.encryption/decrypt", this.delegationCids)
    ) {
      return new Response("delegated decrypt proof required", { status: 403 });
    }
    return this.decryptResponse(authorization, body);
  }

  /** Unwrap the envelope key, rewrap it to the receiver, and sign the bound result. */
  private decryptResponse(authorization: string, body: DecryptRequestBody): Response {
    const expectedWrappedKeyHash = canonicalHashHex(
      (bytes) => this.wasm.vault_sha256(bytes),
      body.encryptedSymmetricKey,
    );
    if (body.encryptedSymmetricKeyHash !== expectedWrappedKeyHash) {
      return new Response("encrypted key hash mismatch", { status: 400 });
    }

    const symmetricKey = this.unwrapForNetwork(body);
    const wrappedKey = body.receiverKemPublicKey === undefined
      ? this.wrapForReceiver(fromBase64(body.receiverPublicKey), symmetricKey)
      : sealKeyV3(
        {
          x25519PublicKey: fromBase64(body.receiverPublicKey),
          kemPublicKey: fromBase64(body.receiverKemPublicKey),
        },
        symmetricKey,
        {
          purpose: "receiver-key",
          networkId: body.networkId,
          keyPath: body.keyPath ?? "",
          keyVersion: body.keyVersion,
          metadata: {},
        },
      );
    const invocationCid = this.cidForAuthorization(authorization);
    const requestHash = Buffer.from(
      this.wasm.vault_sha256(
        new TextEncoder().encode(`${invocationCid}${canonicalHashHex(
          (bytes) => this.wasm.vault_sha256(bytes),
          body,
        )}`),
      ),
    ).toString("hex");
    const response: DecryptResponseBody = {
      type: "tinycloud.encryption.decrypt-result/v1",
      targetNode: this.nodeId,
      networkId: body.networkId,
      invocationCid,
      encryptedSymmetricKeyHash: body.encryptedSymmetricKeyHash,
      receiverPublicKeyHash: body.receiverPublicKeyHash,
      wrappedKey: base64(wrappedKey),
      alg: body.receiverKemPublicKey === undefined ? "x25519-aes256gcm/v1" : KEY_WRAP_V3_ALG,
      ...(body.receiverKemPublicKey === undefined
        ? {}
        : {
          receiverKemPublicKeyHash: canonicalHashHex(
            (bytes) => this.wasm.vault_sha256(bytes),
            body.receiverKemPublicKey,
          ),
        }),
      keyVersion: body.keyVersion,
      requestHash,
      nodeId: this.nodeId,
      nodeSignature: "",
    };
    response.nodeSignature = base64(
      ed25519.sign(
        new TextEncoder().encode(canonicalSignedResponse(response)),
        this.nodePrivateKey,
      ),
    );
    this.observed.delegatedDecrypt = true;
    return this.json(response);
  }

  private async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204 });
    if (request.method === "GET" && /^\/v[12]\/locations\//.test(url.pathname)) {
      return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/healthz" && request.method === "GET") return new Response("ok");
    if (url.pathname === "/info" && request.method === "GET") {
      return this.json({
        protocol: this.wasm.protocolVersion(),
        version: "hermetic-browser-fixture",
        features: this.namedKeyPath === undefined ? [] : ["encryption-named-keys-v1"],
        nodeId: this.nodeId,
      });
    }
    if (url.pathname === "/.well-known/tinycloud/node-keys" && request.method === "GET") {
      return this.json({ nodeDid: this.nodeId });
    }
    if (url.pathname.startsWith("/peer/generate/") && request.method === "GET") {
      return new Response(this.nodeId, {
        headers: { "content-type": "text/plain" },
      });
    }
    if (url.pathname === "/delegate" && request.method === "POST") {
      this.observed.delegationAttempts += 1;
      if (this.delegateFailureStatus !== null) {
        return new Response("delegate failure injected by loopback", { status: this.delegateFailureStatus });
      }
      const authorization = request.headers.get("authorization");
      if (!authorization) return new Response("missing authorization", { status: 401 });
      // Wallet-mode runtime grant activation uses a signed CACAO header;
      // portable child grants use compact UCANs and are verified here.
      const payload = authorization.replace(/^Bearer /i, "").split(".").length === 3
        ? verifiedCompactPayload(authorization)
        : {};
      if (!payload.iss) await this.activateBrowserSession(authorization);
      if (!payload.iss && this.refuseRootRawCidAuthority &&
        await this.hasRootRawCidRevocation(authorization)) {
        return new Response("Cannot find parent delegation", { status: 401 });
      }
      if (payload.iss) this.observed.signingIssuers.push(payload.iss);
      const cid = this.cidForAuthorization(authorization);
      if (this.rejectedActivationCids.has(cid)) {
        return new Response("delegation chain rejected by loopback transport", { status: 403 });
      }
      this.observed.signedDelegation = true;
      this.observed.delegations += 1;
      this.activations.add(cid);
      this.delegationCids.add(cid);
      if (payload.iss) this.activatedGrants.push(payload);
      return this.json({ activated: [cid], skipped: [] });
    }

    if (url.pathname === "/delegation/query" && request.method === "POST") {
      const authorization = request.headers.get("authorization");
      if (!authorization) return new Response("missing authorization", { status: 401 });
      verifiedCompactPayload(authorization);
      // The owner fixture has no delegation/list authority. The CLI must use
      // its CID-bound local artifact when that node query is forbidden.
      return new Response("delegation list authority unavailable", { status: 403 });
    }

    if (url.pathname === "/revoke" && request.method === "POST") {
      const authorization = request.headers.get("authorization");
      if (!authorization) return new Response("missing authorization", { status: 401 });
      const payload = verifiedCompactPayload(authorization);
      const target = Object.entries(payload.att ?? {}).find(([, actions]) =>
        Object.keys(actions).includes("tinycloud.delegation/revoke")
      )?.[0];
      if (!target?.startsWith("urn:cid:")) return new Response("delegation revoke proof required", { status: 403 });
      const cid = target.slice("urn:cid:".length);
      if (!this.delegationCids.has(cid)) return new Response("delegation not found", { status: 404 });
      this.revokedDelegationCids.add(cid);
      this.observed.revocations += 1;
      return this.json({ cid, revoked: true });
    }

    const descriptorPrefix = "/encryption/networks/";
    if (
      url.pathname.startsWith(descriptorPrefix) &&
      request.method === "GET" &&
      !url.pathname.endsWith("/decrypt")
    ) {
      if (!this.networkId) return new Response("network not found", { status: 404 });
      return this.json(this.descriptor());
    }

    if (url.pathname === "/invoke" && request.method === "POST") {
      const authorization = request.headers.get("authorization");
      if (!authorization) return new Response("missing authorization", { status: 401 });
      const payload = verifiedCompactPayload(authorization);
      if (this.namedKeyPath !== undefined && Object.values(payload.att ?? {}).some((actions) =>
        Object.hasOwn(actions, "tinycloud.encryption/decrypt")
      )) {
        return this.decryptWithNamedKey(request, authorization, payload);
      }
      const invoked: HermeticInvocationRecord[] = [];
      for (const [resource, actions] of Object.entries(payload.att ?? {})) {
        const [space = "", service = "", ...path] = resource.split("/");
        for (const action of Object.keys(actions)) {
          invoked.push({ service, action, space, path: path.join("/") });
        }
      }
      this.invocationLog.push(...invoked);
      const stallMatch = this.stallMatch;
      if (stallMatch !== null && invoked.some((invocation) => stallMatch(invocation))) {
        const stalled = new Response(null, { status: 404 });
        this.stalledResponses.add(stalled);
        return stalled;
      }
      if (invoked.some((invocation) =>
        invocation.action === "tinycloud.kv/get" && this.deniedKvReadPaths.has(invocation.path)
      )) {
        return new Response("kv/get refused by loopback", { status: 403 });
      }
      if (payload.prf?.some((cid) => this.revokedDelegationCids.has(cid))) {
        this.observed.revokedInvocations += 1;
        return new Response("delegation has been revoked", { status: 403 });
      }
      if (this.targetsBrowserCredentials(payload) && !this.matchesBrowserSession(payload)) {
        return new Response("activated browser session proof required", { status: 403 });
      }
      if (payload.iss) this.observed.signingIssuers.push(payload.iss);
      const writes = Object.entries(payload.att ?? {}).flatMap(([resource, actions]) =>
        Object.keys(actions).map((action) => ({ resource, action }))
      ).filter(({ resource, action }) => {
        if (action !== "tinycloud.kv/put") return false;
        const separator = resource.lastIndexOf("/kv/");
        if (separator < 0) return false;
        const space = resource.slice(0, separator).toLowerCase();
        return this.kvData.has(space) &&
          hasExactCapability(payload, resource, action, this.delegationCids);
      });
      if (writes.length > 0) {
        const written: string[] = [];
        const contentType = request.headers.get("content-type") ?? "";
        if (writes.length === 1 && !contentType.startsWith("multipart/form-data")) {
          const write = writes[0]!;
          const separator = write.resource.lastIndexOf("/kv/");
          const targetSpace = write.resource.slice(0, separator).toLowerCase();
          const path = write.resource.slice(separator + 4);
          this.kvData.get(targetSpace)!.set(path, new Uint8Array(await request.arrayBuffer()));
          written.push(path);
        } else {
          const form = await request.formData();
          for (const write of writes) {
            const separator = write.resource.lastIndexOf("/kv/");
            const targetSpace = write.resource.slice(0, separator).toLowerCase();
            const path = write.resource.slice(separator + 4);
            const encodedPath = encodeURIComponent(path).replace(/[!'()*]/g, (character) =>
              `%${character.charCodeAt(0).toString(16).toUpperCase()}`
            );
            const part = form.get(path) ?? form.get(encodedPath);
            if (!(part instanceof Blob)) return new Response("missing batch value", { status: 400 });
            const text = await part.text();
            const value = part.type.includes("application/json") || /^(?:\{|\[)/.test(text.trimStart())
              ? JSON.parse(text)
              : text;
            this.kvData.get(targetSpace)!.set(path, value);
            written.push(path);
          }
        }
        this.observed.signedInvocation = true;
        this.observed.kvWrites += written.length;
        const response = this.json({ written, count: written.length });
        if (writes.length === 1) {
          const separator = writes[0]!.resource.lastIndexOf("/kv/");
          const value = this.kvData.get(writes[0]!.resource.slice(0, separator).toLowerCase())!.get(written[0]!);
          const bytes = value instanceof Uint8Array ? value : Buffer.from(JSON.stringify(value));
          response.headers.set("etag", `"${createHash("sha256").update(bytes).digest("hex")}"`);
        }
        return response;
      }
      const capabilities = Object.entries(payload.att ?? {}).flatMap(([resource, actions]) =>
        Object.keys(actions).map((action) => ({ resource, action }))
      ).filter(({ action }) => action === "tinycloud.kv/get" || action === "tinycloud.kv/list")
        .filter(({ resource, action }) => {
          const separator = resource.lastIndexOf("/kv/");
          const boundary = separator >= 0
            ? separator
            : resource.endsWith("/kv")
            ? resource.length - 3
            : -1;
          if (boundary < 0) return false;
          const space = resource.slice(0, boundary).toLowerCase();
          return this.kvData.has(space) &&
            (hasExactCapability(payload, resource, action, this.delegationCids) ||
              this.authorizedByActivatedGrant(payload, resource, action));
        });
      if (capabilities.length > 1 && capabilities.every(({ action }) => action === "tinycloud.kv/get")) {
        const results = capabilities.map(({ resource, action }) => {
          const separator = resource.lastIndexOf("/kv/");
          const space = resource.slice(0, separator).toLowerCase();
          const key = resource.slice(separator + 4);
          const entries = this.kvData.get(space)!;
          this.observed.signedInvocation = true;
          this.observed.delegatedKvRead = true;
          this.observed.kvReads += 1;
          this.observed.delegatedKvResources.push(`${action}:${resource.toLowerCase()}`);
          if (!entries.has(key)) {
            return { key, ok: false, error: { code: "KV_NOT_FOUND", message: "Key not found" } };
          }
          const value = entries.get(key);
          const bytes = value instanceof Uint8Array ? value : Buffer.from(JSON.stringify(value));
          return {
            key,
            ok: true,
            dataBase64: base64(bytes),
            headers: {
              "content-type": value instanceof Uint8Array ? "application/octet-stream" : "application/json",
              etag: `"${createHash("sha256").update(bytes).digest("hex")}"`,
            },
          };
        });
        return this.json({ results });
      }
      const capability = capabilities[0];
      if (capability) {
        const separator = capability.resource.lastIndexOf("/kv/");
        const compactSeparator = capability.resource.endsWith("/kv")
          ? capability.resource.length - 3
          : -1;
        const boundary = separator >= 0 ? separator : compactSeparator;
        const targetSpace = boundary >= 0 ? capability.resource.slice(0, boundary) : "";
        const path = separator >= 0 ? capability.resource.slice(separator + 4) : "";
        const entries = this.kvData.get(targetSpace.toLowerCase());
        if (entries) {
          this.observed.signedInvocation = true;
          this.observed.delegatedKvRead = true;
          this.observed.kvReads += 1;
          this.observed.delegatedKvResources.push(`${capability.action}:${capability.resource.toLowerCase()}`);
          if (capability.action === "tinycloud.kv/list") {
            return this.json([...entries.keys()].filter((key) => key.startsWith(path)).sort());
          }
          if (!entries.has(path)) return new Response("not found", { status: 404 });
          const value = entries.get(path);
          const bytes = value instanceof Uint8Array ? value : Buffer.from(JSON.stringify(value));
          return new Response(bytes, { headers: {
            "content-type": value instanceof Uint8Array ? "application/octet-stream" : "application/json",
            etag: `"${createHash("sha256").update(bytes).digest("hex")}"`,
          } });
        }
      }

      // Only a session registered with `allowInvocationProof(cid, { spaceList: true })`
      // holds tinycloud.space/list; any other space invocation is refused as the node does.
      const spaceInvocation = invoked.find((invocation) => invocation.service === "space");
      if (spaceInvocation) {
        if (spaceInvocation.action === "tinycloud.space/list" &&
          payload.prf?.some((cid) => this.spaceListProofCids.has(cid))) {
          return this.json(this.ownedSpaces);
        }
        return new Response(
          `Unauthorized Action: ${spaceInvocation.space}/space/${spaceInvocation.path} ${spaceInvocation.action}`,
          { status: 401 },
        );
      }
      this.assertConfigured();
      const resource = `${this.spaceId}/kv/${SECRET_PATH}`;
      if (
        !hasExactCapability(
          payload,
          resource,
          "tinycloud.kv/get",
          this.delegationCids,
        ) && !this.authorizedByActivatedGrant(payload, resource, "tinycloud.kv/get")
      ) {
        return new Response("delegated kv/get proof required", { status: 403 });
      }
      if (!this.secretPresent) return new Response("not found", { status: 404 });
      this.observed.signedInvocation = true;
      this.observed.delegatedKvRead = true;
      return this.json(this.envelope);
    }

    if (url.pathname.endsWith("/decrypt") && request.method === "POST") {
      this.assertConfigured();
      const authorization = request.headers.get("authorization");
      if (!authorization) return new Response("missing authorization", { status: 401 });
      const payload = verifiedCompactPayload(authorization);
      if (payload.iss) this.observed.signingIssuers.push(payload.iss);
      const bodyText = await request.text();
      const body = JSON.parse(bodyText) as DecryptRequestBody;
      if (canonicalizeEncryptionJson(body) !== bodyText) {
        return new Response("non-canonical decrypt body", { status: 400 });
      }
      if (
        body.networkId !== this.networkId ||
        !hasExactCapability(
          payload,
          this.networkId,
          "tinycloud.encryption/decrypt",
          this.delegationCids,
        )
      ) {
        return new Response("delegated decrypt proof required", { status: 403 });
      }
      return this.decryptResponse(authorization, body);
    }

    return new Response("not found", { status: 404 });
  }
}

export interface HermeticBrowserCredentialBoundary {
  readonly host: string;
  readonly ownerDid: string;
  readonly credentialsSpaceId: string;
  stats(): Readonly<{
    signedInvocation: boolean;
    kvReads: number;
    kvWrites: number;
  }>;
  unrelatedInvocationStatus(): Promise<number>;
  stop(): void;
}

/** Host-only boundary for browser-owned credential integration tests. */
export async function createHermeticBrowserCredentialBoundary(
  ownerAddress: string,
): Promise<HermeticBrowserCredentialBoundary> {
  const transport = new LoopbackEncryptedNode();
  await transport.ready();
  const checksummed = transport.wasm.ensureEip55(ownerAddress);
  const ownerDid = `did:pkh:eip155:${OWNER_CHAIN_ID}:${checksummed}`;
  const accountSpaceId = transport.wasm
    .makeSpaceId(checksummed, OWNER_CHAIN_ID, "account")
    .toLowerCase();
  const credentialsSpaceId = transport.wasm
    .makeSpaceId(checksummed, OWNER_CHAIN_ID, "credentials")
    .toLowerCase();
  transport.configureKv(accountSpaceId, {
    [`spaces/${credentialsSpaceId}`]: {
      spaceId: credentialsSpaceId,
      name: "credentials",
      ownerDid,
      type: "owned",
      permissions: ["tinycloud.kv/get", "tinycloud.kv/put", "tinycloud.kv/list"],
      status: "active",
    },
  });
  transport.provisionKv(credentialsSpaceId);
  transport.configureBrowserCredentialBoundary(ownerDid, credentialsSpaceId);
  return {
    host: transport.host,
    ownerDid,
    credentialsSpaceId,
    stats: () => ({
      signedInvocation: transport.observed.signedInvocation,
      kvReads: transport.observed.kvReads,
      kvWrites: transport.observed.kvWrites,
    }),
    unrelatedInvocationStatus: () => transport.unrelatedBrowserInvocationStatus(),
    stop: () => transport.stop(),
  };
}

function makeNode(
  host: string,
  privateKey: string,
  wasmBindings: NodeWasmBindings,
  signStrategy?: SignStrategy,
): {
  node: TinyCloudNode;
  signer: PrivateKeySigner;
} {
  const signer = new PrivateKeySigner(privateKey, OWNER_CHAIN_ID);
  return {
    signer,
    node: new TinyCloudNode({ host, tinycloudRegistryUrl: host, signer, wasmBindings, signStrategy }),
  };
}

async function makeSession(
  node: TinyCloudNode,
  signer: PrivateKeySigner,
  input: {
    address: string;
    spaceId: string;
    abilities: Record<string, Record<string, string[]>>;
    rawAbilities?: Record<string, string[]>;
  },
): Promise<TinyCloudSession> {
  const wasm = (node as unknown as { wasmBindings: NodeWasmBindings }).wasmBindings;
  const jwk = (node as unknown as { sessionKeyJwk: object }).sessionKeyJwk;
  const issuedAt = new Date();
  const prepared = wasm.prepareSession({
    abilities: input.abilities,
    ...(input.rawAbilities ? { rawAbilities: input.rawAbilities } : {}),
    address: wasm.ensureEip55(input.address),
    chainId: OWNER_CHAIN_ID,
    domain: "127.0.0.1",
    issuedAt: issuedAt.toISOString(),
    expirationTime: new Date(issuedAt.getTime() + 60 * 60_000).toISOString(),
    spaceId: input.spaceId,
    jwk,
  });
  const signature = await signer.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  return {
    address: input.address,
    chainId: OWNER_CHAIN_ID,
    sessionKey: "default",
    spaceId: input.spaceId,
    delegationCid: session.delegationCid,
    delegationHeader: session.delegationHeader,
    verificationMethod: node.sessionDid,
    jwk: jwk as TinyCloudSession["jwk"],
    siwe: prepared.siwe,
    signature,
  };
}

function installSession(node: TinyCloudNode, session: TinyCloudSession): void {
  const internals = node as unknown as {
    auth: { setRestoredTinyCloudSession(session: TinyCloudSession, hosts: string[]): void };
    _address: string;
    _chainId: number;
    initializeServices(): void;
  };
  internals.auth.setRestoredTinyCloudSession(session, [node.hosts[0]!]);
  internals._address = session.address;
  internals._chainId = session.chainId;
  internals.initializeServices();
}

export interface HermeticEncryptedNode {
  readonly host: string;
  /** Authenticated owner used by cross-origin sharing smoke tests. */
  readonly owner: TinyCloudNode;
  readonly delegate: TinyCloudNode;
  readonly restorableSession: {
    delegationHeader: { Authorization: string };
    delegationCid: string;
    spaceId: string;
    jwk: object;
    verificationMethod: string;
    address: string;
    chainId: number;
    siwe: string;
    signature: string;
    tinycloudHosts: string[];
  };
  readonly ownerRestorableSession: HermeticEncryptedNode["restorableSession"];
  readonly ownerPrivateKey: string;
  readonly ownerDid: string;
  readonly accountSpaceId: string;
  readonly applicationsSpaceId: string;
  readonly permissions: readonly PermissionEntry[];
  readonly unrelatedAudience: string;
  nativeBearerStats(): Readonly<{
    delegations: number;
    delegationAttempts: number;
    revocations: number;
    revokedInvocations: number;
    kvReads: number;
    kvWrites: number;
  }>;
  /** Every HTTP request received so far, in order. */
  requests(): readonly HermeticRequestRecord[];
  /** Every capability of every verified `/invoke` invocation so far, in order. */
  invocations(): readonly HermeticInvocationRecord[];
  rejectRootRawCidActivations(refuse: boolean): void;
  /** Answer every `/delegate` with this HTTP status (`null`: activate normally); forgets earlier grant activations. */
  failDelegate(status: number | null): void;
  /** Refuse (403) `kv/get` on exactly these KV paths (e.g. `vault/secrets/B`); replaces the previous list. */
  denyKvReads(paths: readonly string[]): void;
  /** Stall matching `/invoke` requests with a 404 whose body never finishes; `null` disables. */
  stallInvocations(match: ((invocation: HermeticInvocationRecord) => boolean) | null): void;
  /** How many `/decrypt` requests the node received. */
  decryptRequests(): number;
  /** Whether the canary secret exists (as another client writing it would make it). */
  setSecretPresent(value: boolean): void;
  configureKv(spaceId: string, entries: Readonly<Record<string, unknown>>): void;
  provisionKvSpace(spaceId: string): void;
  /**
   * Accept a session delegation as an invocation proof, as a node accepts an
   * activated session. With `spaceList`, that session may also invoke
   * `tinycloud.space/list`, which returns the owner's `secrets` and `applications` spaces.
   */
  allowInvocationProof(cid: string, options?: { spaceList?: boolean }): void;
  /** Serve the encrypted secret without minting a delegation, for grants authorized elsewhere. */
  provisionSecret(): void;
  createRestoredDelegate(): TinyCloudNode;
  createRotatedRestorableSession(): Promise<HermeticEncryptedNode["restorableSession"]>;
  mintDelegation(): Promise<Awaited<ReturnType<TinyCloudNode["delegateTo"]>>["delegation"]>;
  mintDelegationWithPermissions(
    permissions: PermissionEntry[],
  ): Promise<Awaited<ReturnType<TinyCloudNode["delegateTo"]>>["delegation"]>;
  mintDelegationForAudience(
    audience: string,
  ): Promise<Awaited<ReturnType<TinyCloudNode["delegateTo"]>>["delegation"]>;
  mintDelegationForAudienceWithPermissions(
    audience: string,
    permissions: PermissionEntry[],
    options?: { expiry?: string | number },
  ): Promise<Awaited<ReturnType<TinyCloudNode["delegateTo"]>>["delegation"]>;
  mintUntrustedDelegation(): Promise<Awaited<ReturnType<TinyCloudNode["delegateTo"]>>["delegation"]>;
  readAndDecrypt(node: TinyCloudNode, delegation: ValidatedRuntimeDelegation): Promise<void>;
  assertNarrowDelegatedReadAndDecrypt(
    delegation: ValidatedRuntimeDelegation,
    expectedSigningIssuer?: string,
  ): void;
  assertDelegatedKvResources(resources: readonly string[]): void;
  stop(): void;
}

/**
 * Build a loopback encrypted-node fixture for delegation tests.
 *
 * The owner and delegate use real NodeWasmBindings to create base sessions,
 * mint the compact UCAN, CID-bind it, install it, and sign KV/decrypt
 * invocations. The HTTP server is deliberately minimal: it validates the
 * received invocation shape/proof and performs real X25519 + authenticated
 * symmetric encryption through the same WASM crypto methods. It emulates only
 * host-side UCAN chain/revocation storage and request authorization.
 */
export async function createHermeticEncryptedNode(
  options: Readonly<{
    delegateBasePermissions?: boolean;
    delegateSignStrategy?: SignStrategy;
    secretPayloadValue?: string;
    secretPresent?: boolean;
    /**
     * Seal the canary secret to its own key (`secrets/<name>`) instead of the
     * network key. Then `permissions` names `decrypt` on that key, and the node
     * serves named-key decrypt for it.
     */
    secretSealedToKey?: boolean;
    namedKeysSupported?: boolean;
    ownerConnectorCapabilities?: boolean;
    ownerPrivateKey?: string;
    delegatePrivateKey?: string;
    nodePrivateKey?: Uint8Array;
    networkSeed?: Uint8Array;
  }> = {},
): Promise<HermeticEncryptedNode> {
  const transport = new LoopbackEncryptedNode({
    nodePrivateKey: options.nodePrivateKey,
    networkSeed: options.networkSeed,
  });
  await transport.ready();
  const ownerPrivateKey = options.ownerPrivateKey ?? OWNER_PRIVATE_KEY;
  const ownerRuntime = makeNode(
    transport.host,
    ownerPrivateKey,
    transport.wasm,
  );
  const delegateRuntime = makeNode(
    transport.host,
    options.delegatePrivateKey ?? DELEGATE_PRIVATE_KEY,
    transport.wasm,
    options.delegateSignStrategy,
  );
  const ownerAddress = await ownerRuntime.signer.getAddress();
  const spaceId = transport.wasm.makeSpaceId(ownerAddress, OWNER_CHAIN_ID, "secrets");
  const ownerDid = `did:pkh:eip155:${OWNER_CHAIN_ID}:${transport.wasm.ensureEip55(ownerAddress)}`;
  const networkId = `urn:tinycloud:encryption:${ownerDid}:default`;
  const accountSpaceId = transport.wasm.makeSpaceId(ownerAddress, OWNER_CHAIN_ID, "account").toLowerCase();
  const applicationsSpaceId = transport.wasm.makeSpaceId(ownerAddress, OWNER_CHAIN_ID, "applications").toLowerCase();
  const sealedToKey = options.secretSealedToKey === true;
  const permissions: PermissionEntry[] = [
    {
      service: "tinycloud.encryption",
      path: sealedToKey ? `${networkId}/${SECRET_KEY_PATH}` : networkId,
      actions: ["tinycloud.encryption/decrypt"],
    },
    {
      service: "tinycloud.kv",
      space: spaceId,
      path: SECRET_PATH,
      actions: ["tinycloud.kv/get"],
    },
  ];
  transport.configureNetwork(spaceId, networkId);
  if (sealedToKey || options.namedKeysSupported) transport.serveNamedKey(SECRET_KEY_PATH);
  transport.configureOwnedSpaces([
    { id: spaceId, name: "secrets", owner: ownerDid },
    { id: transport.wasm.makeSpaceId(ownerAddress, OWNER_CHAIN_ID, "applications"), name: "applications", owner: ownerDid },
  ]);
  transport.setSecretPresent(options.secretPresent ?? true);
  transport.configureKv(accountSpaceId, {
    "spaces/applications": {
      spaceId: applicationsSpaceId,
      name: "applications",
      ownerDid,
      type: "owned",
      permissions: ["tinycloud.kv/get", "tinycloud.kv/list"],
      status: "active",
    },
    "applications/agent-demo": {
      appId: "agent-demo",
      manifests: [{ name: "Agent Demo" }],
      name: "Agent Demo",
    },
  });
  transport.configureKv(applicationsSpaceId, {
    "agents/demo/profile": { name: "Ada", role: "operator" },
    "agents/demo/settings": { notifications: true },
    "agents/sibling/private": { hidden: true },
  });

  const ownerSessionSpaceId = options.nativeBearerPath === undefined ? spaceId : applicationsSpaceId;
  const ownerSessionAbilities = options.nativeBearerPath === undefined
    ? { kv: { [SECRET_PATH]: ["tinycloud.kv/get"] } }
    : { kv: { [options.nativeBearerPath]: ["tinycloud.kv/get", "tinycloud.kv/put"] } };
  const ownerSession = await makeSession(ownerRuntime.node, ownerRuntime.signer, {
    address: ownerAddress,
    spaceId: ownerSessionSpaceId,
    abilities: ownerSessionAbilities,
    rawAbilities: {
      [networkId]: ["tinycloud.encryption/decrypt"],
      ...(sealedToKey ? { [`${networkId}/${SECRET_KEY_PATH}`]: ["tinycloud.encryption/decrypt"] } : {}),
      [`${accountSpaceId}/kv/spaces/`]: ["tinycloud.kv/get", "tinycloud.kv/list"],
      [`${applicationsSpaceId}/kv/agents/demo/profile`]: ["tinycloud.kv/get"],
      ...(options.ownerConnectorCapabilities
        ? {
          [`${applicationsSpaceId}/sql/xyz.tinycloud.tinychat/connectors`]: ["tinycloud.sql/read"],
          [`${applicationsSpaceId}/kv/xyz.tinycloud.tinychat/connectors/`]: ["tinycloud.kv/get", "tinycloud.kv/list"],
        }
        : {}),
    },
  });
  installSession(ownerRuntime.node, ownerSession);
  // Native bearer owners write through their authenticated primary session
  // before creating the child read delegation.  Treat that base proof as an
  // accepted invocation proof just as a real node does.
  if (options.nativeBearerPath !== undefined) transport.allowInvocationProof(ownerSession.delegationCid);

  const delegateAddress = await delegateRuntime.signer.getAddress();
  const delegateSession = await makeSession(delegateRuntime.node, delegateRuntime.signer, {
    address: delegateAddress,
    spaceId,
    abilities: options.delegateBasePermissions
      ? { kv: { [SECRET_PATH]: ["tinycloud.kv/get"] } }
      : {},
    ...(options.delegateBasePermissions
      ? { rawAbilities: { [networkId]: ["tinycloud.encryption/decrypt"] } }
      : {}),
  });
  installSession(delegateRuntime.node, delegateSession);
  transport.allowInvocationProof(delegateSession.delegationCid);

  const descriptor: NetworkDescriptor = {
    networkId,
    ownerDid,
    name: "default",
    members: [{ nodeId: transport.nodeId, role: "primary" }],
    threshold: { n: 1, t: 1 },
    state: "active",
    publicEncryptionKey: base64(transport.networkKeyPair.publicKey),
    alg: KEY_WRAP_V3_ALG,
    keyVersion: 1,
    ...transport.attestedKeyFields(),
    keyBackend: "local-one-of-one",
    createdAt: "2026-07-14T00:00:00.000Z",
    updatedAt: "2026-07-14T00:00:00.000Z",
  };
  const plaintextBytes = new TextEncoder().encode(options.secretPayloadValue === undefined
    ? PLAINTEXT
    : JSON.stringify({
      value: options.secretPayloadValue,
      createdAt: "2026-07-16T00:00:00.000Z",
      updatedAt: "2026-07-16T00:00:00.000Z",
    }));
  let envelope: InlineEncryptedEnvelope;
  if (sealedToKey) {
    try {
      envelope = await delegateRuntime.node.keys.encrypt(
        SECRET_KEY_PATH,
        plaintextBytes,
        {
          networkId,
          aad: new TextEncoder().encode(`tinycloud.vault:${spaceId}:${SECRET_PATH.slice("vault/".length)}`),
          descriptor: {
            networkId,
            keyPath: SECRET_KEY_PATH,
            publicEncryptionKey: base64(transport.networkKeyPair.publicKey),
            alg: KEY_WRAP_V3_ALG,
            keyVersion: 1,
            state: "active",
            kind: "deletable",
            ...transport.attestedKeyFields(SECRET_KEY_PATH),
          },
        },
      );
    } catch (error) {
      transport.stop();
      throw new Error(`failed to prepare encrypted fixture: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else {
    const sealed = await delegateRuntime.node.encryption.encryptToNetwork(
      networkId,
      plaintextBytes,
      { descriptor },
    );
    if (!sealed.ok) {
      transport.stop();
      throw new Error(`failed to prepare encrypted fixture: ${sealed.error.message}`);
    }
    envelope = sealed.data;
  }

  const mint = async (audience: string) => {
    const minted = await ownerRuntime.node.delegateTo(audience, permissions);
    transport.configure({
      spaceId,
      networkId,
      delegationCid: minted.delegation.cid,
      envelope,
    });
    return minted.delegation;
  };

  const unrelatedManager = transport.wasm.createSessionManager();
  const unrelatedAudience = unrelatedManager
    .getDID(unrelatedManager.createSessionKey("unrelated"))
    .split("#", 1)[0]!;
  const delegateAudience = delegateRuntime.node.sessionDid.split("#", 1)[0]!;

  return {
    host: transport.host,
    owner: ownerRuntime.node,
    delegate: delegateRuntime.node,
    restorableSession: {
      delegationHeader: delegateSession.delegationHeader,
      delegationCid: delegateSession.delegationCid,
      spaceId: delegateSession.spaceId,
      jwk: delegateSession.jwk,
      verificationMethod: delegateSession.verificationMethod,
      address: delegateSession.address,
      chainId: delegateSession.chainId,
      siwe: delegateSession.siwe,
      signature: delegateSession.signature,
      tinycloudHosts: [transport.host],
    },
    ownerRestorableSession: {
      delegationHeader: ownerSession.delegationHeader,
      delegationCid: ownerSession.delegationCid,
      spaceId: ownerSession.spaceId,
      jwk: ownerSession.jwk,
      verificationMethod: ownerSession.verificationMethod,
      address: ownerSession.address,
      chainId: ownerSession.chainId,
      siwe: ownerSession.siwe,
      signature: ownerSession.signature,
      tinycloudHosts: [transport.host],
    },
    ownerPrivateKey,
    ownerDid,
    accountSpaceId,
    applicationsSpaceId,
    permissions,
    unrelatedAudience,
    nativeBearerStats: () => ({
      delegations: transport.observed.delegations,
      delegationAttempts: transport.observed.delegationAttempts,
      revocations: transport.observed.revocations,
      revokedInvocations: transport.observed.revokedInvocations,
      kvReads: transport.observed.kvReads,
      kvWrites: transport.observed.kvWrites,
    }),
    requests: () => [...transport.requestLog],
    invocations: () => [...transport.invocationLog],
    rejectRootRawCidActivations: (refuse) => transport.rejectRootRawCidActivations(refuse),
    failDelegate: (status) => transport.failDelegate(status),
    denyKvReads: (paths) => transport.denyKvReads(paths),
    stallInvocations: (match) => transport.stallInvocations(match),
    decryptRequests: () => transport.requestLog.filter((request) => request.path.endsWith("/decrypt")).length,
    setSecretPresent: (value) => transport.setSecretPresent(value),
    configureKv: (requestedSpaceId, entries) => transport.configureKv(requestedSpaceId, entries),
    provisionKvSpace: (requestedSpaceId) => transport.provisionKv(requestedSpaceId),
    allowInvocationProof: (cid, proofOptions) => transport.allowInvocationProof(cid, proofOptions),
    provisionSecret: () => transport.configure({
      spaceId,
      networkId,
      delegationCid: delegateSession.delegationCid,
      envelope,
    }),
    createRestoredDelegate: () =>
      new TinyCloudNode({ host: transport.host, tinycloudRegistryUrl: transport.host, wasmBindings: transport.wasm }),
    async createRotatedRestorableSession() {
      const rotatedRuntime = makeNode(
        transport.host,
        ROTATED_DELEGATE_PRIVATE_KEY,
        transport.wasm,
      );
      const rotatedAddress = await rotatedRuntime.signer.getAddress();
      const rotatedSession = await makeSession(rotatedRuntime.node, rotatedRuntime.signer, {
        address: rotatedAddress,
        spaceId,
        abilities: {},
      });
      return {
        delegationHeader: rotatedSession.delegationHeader,
        delegationCid: rotatedSession.delegationCid,
        spaceId: rotatedSession.spaceId,
        jwk: rotatedSession.jwk,
        verificationMethod: rotatedSession.verificationMethod,
        address: rotatedSession.address,
        chainId: rotatedSession.chainId,
        siwe: rotatedSession.siwe,
        signature: rotatedSession.signature,
        tinycloudHosts: [transport.host],
      };
    },
    mintDelegation: () => mint(delegateAudience),
    mintDelegationWithPermissions: (requestedPermissions) =>
      ownerRuntime.node.delegateTo(delegateAudience, requestedPermissions).then(({ delegation }) => {
        transport.configure({
          spaceId,
          networkId,
          delegationCid: delegation.cid,
          envelope,
        });
        return delegation;
      }),
    mintDelegationForAudience: mint,
    mintDelegationForAudienceWithPermissions: (audience, requestedPermissions, options) =>
      ownerRuntime.node.delegateTo(audience, requestedPermissions, options).then(({ delegation }) => {
        transport.configure({
          spaceId,
          networkId,
          delegationCid: delegation.cid,
          envelope,
        });
        return delegation;
      }),
    async mintUntrustedDelegation() {
      const delegation = await mint(delegateAudience);
      transport.rejectActivation(delegation.cid);
      return delegation;
    },
    async readAndDecrypt(node, delegation) {
      const read = await node.kv.get<InlineEncryptedEnvelope>(SECRET_PATH);
      if (!read.ok || !read.data.data) {
        throw new Error("loopback delegated KV read failed");
      }
      const decrypted = await node.encryption.decryptEnvelope(
        read.data.data,
        { proofs: [delegation.cid] },
      );
      if (!decrypted.ok || new TextDecoder().decode(decrypted.data) !== PLAINTEXT) {
        throw new Error("loopback delegated decrypt failed");
      }
    },
    assertNarrowDelegatedReadAndDecrypt(delegation, expectedSigningIssuer) {
      if (!transport.observed.signedDelegation || !transport.observed.signedInvocation ||
        !transport.observed.delegatedKvRead || !transport.observed.delegatedDecrypt) {
        throw new Error("loopback did not validate signed delegation and invocation traffic");
      }
      if (!transport.activations.has(delegation.cid)) {
        throw new Error("loopback did not observe the validated delegation activation");
      }
      if (expectedSigningIssuer && !transport.observed.signingIssuers.some((issuer) =>
        principalDidEquals(issuer, expectedSigningIssuer)
      )) {
        throw new Error("loopback did not observe a signature from the expected restored session key");
      }
    },
    assertDelegatedKvResources(resources) {
      for (const resource of resources) {
        if (!transport.observed.delegatedKvResources.includes(resource)) {
          throw new Error(`loopback did not validate delegated KV resource ${resource}`);
        }
      }
    },
    stop: () => transport.stop(),
  };
}
