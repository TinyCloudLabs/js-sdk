import { z } from "zod";
import type { SecretReadResult } from "@tinycloud/node-sdk";
import { secretKeyPath } from "@tinycloud/sdk-services";
import { formatKeyResource, parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";

import type { PermissionEntry } from "@tinycloud/sdk-core";

import { evaluateOperationAuthority } from "../authority.js";
import { CLI_NAME } from "../cli-name.js";
import {
  type CapabilityAlternative,
  type OperationContext,
  type CapabilityRequirement,
  type OperationDefinition,
  type OperationExecutionOutcome,
  type OperationExposure,
  type OperationSensitivity,
  type RuntimeOperationContext,
  type TinyCloudPosture,
} from "../contract.js";
import { OperationInvocationError, operationError, routingOperationError } from "../errors.js";
import { missingSecretRecovery, ownerOfSpace } from "../secret-request.js";
import {
  normalizeSecretsGetInput,
  operationSpaceResolver,
  resolveSecretReference,
  resolveSecretReferenceForOperation,
  type SecretReference,
  type SecretsGetInput,
} from "../secrets.js";

const NODE_NOT_RESPONDING_MESSAGE =
  "Your storage server isn't responding. Try again in a minute.";

interface SecretsGetOutput {
  readonly value: string;
}

const SecretsGetInputSchema: z.ZodType<SecretsGetInput> = z.object({
  name: z.string(),
  scope: z.string().optional(),
  space: z.string().optional(),
}).strict().superRefine((input, context) => {
  try {
    resolveSecretReference(input);
  } catch {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid secret reference." });
  }
}).transform(normalizeSecretsGetInput);

const SecretsGetOutputSchema: z.ZodType<SecretsGetOutput> = z.object({
  value: z.string(),
}).strict();

const SECRETS_GET_POSTURES: readonly TinyCloudPosture[] = [
  "owner-openkey",
  "delegate-session",
  "local-owner-key",
];

const SECRETS_GET_EXPOSURE: OperationExposure = {
  cli: { status: "required" },
  mcp: { status: "required" },
  skill: { status: "required" },
  docs: { status: "required" },
};

const SECRETS_GET_SENSITIVITY: OperationSensitivity = {
  input: [],
  output: ["/value"],
};

export const secretsGetOperationDefinition: OperationDefinition<SecretsGetInput, SecretsGetOutput> = {
  id: "tinycloud.secrets.get",
  version: 1,
  title: "Get a TinyCloud secret",
  description: "Read and decrypt one secret from the selected TinyCloud secrets space.",
  input: SecretsGetInputSchema,
  output: SecretsGetOutputSchema,
  effects: ["read", "local_write"],
  runtime: "authenticated",
  postures: SECRETS_GET_POSTURES,
  exposure: SECRETS_GET_EXPOSURE,
  sensitivity: SECRETS_GET_SENSITIVITY,
  authority: planSecretGet,
  authorityAlternatives: planSecretGetAuthorityAlternatives,
  runtimeHints: planSecretGetRuntimeHints,
  execute: executeSecretGet,
};

export const secretsGetOperationDefinitions: readonly [typeof secretsGetOperationDefinition] = [
  secretsGetOperationDefinition,
];

function resolveSecretPlanTargets(
  context: RuntimeOperationContext,
  input: SecretsGetInput,
): { readonly reference: SecretReference; readonly networkId: string } {
  const reference = resolveSecretReferenceForOperation(
    input,
    context.runtime.node,
    context.summary.space,
  );
  let networkSpace = reference.space;
  if (input.space === undefined) {
    try {
      networkSpace = operationSpaceResolver(
        context.runtime.node,
        context.summary.space,
      )("secrets");
    } catch {
      // Definition-focused callers may omit authenticated identity metadata;
      // the runtime path supplies the owner space before production planning.
    }
  }
  const networkId = resolveEncryptionNetworkId(context.runtime.node, networkSpace);
  return { reference, networkId };
}

async function planSecretGet(
  context: RuntimeOperationContext,
  input: SecretsGetInput,
): Promise<readonly CapabilityRequirement[]> {
  const { reference, networkId } = resolveSecretPlanTargets(context, input);

  return [
    {
      service: "tinycloud.kv",
      space: reference.space,
      path: reference.permissionPath,
      actions: ["tinycloud.kv/get"],
    },
    planSecretDecrypt(context, reference, networkId),
  ];
}

/**
 * The decrypt a read plans: the secret's own key, so the first approval already names it. The network root only on a
 * non-default network or for a name with no key, or when the session already holds the network and not the key, so a
 * session that reads with the network keeps reading without a new approval.
 */
function planSecretDecrypt(
  context: RuntimeOperationContext,
  reference: SecretReference,
  networkId: string,
): CapabilityRequirement {
  const network: CapabilityRequirement = {
    service: "tinycloud.encryption",
    path: networkId,
    actions: ["tinycloud.encryption/decrypt"],
  };
  const exactKey = exactSecretKeyDecryptCapability(reference, networkId);
  if (exactKey === undefined) return network;
  if (sessionHolds(context, network) && !sessionHolds(context, exactKey)) return network;
  return exactKey;
}

function sessionHolds(context: RuntimeOperationContext, requirement: CapabilityRequirement): boolean {
  const granted = context.runtime?.granted;
  if (!Array.isArray(granted) || granted.length === 0) return false;
  let resolveSpace: ((space: string) => string) | undefined;
  try {
    resolveSpace = operationSpaceResolver(context.runtime.node, context.summary.space);
  } catch {
    // Definition-focused callers may omit authenticated identity metadata.
  }
  try {
    return evaluateOperationAuthority(
      granted as unknown as PermissionEntry[],
      [requirement as unknown as PermissionEntry],
      resolveSpace,
    ).satisfied;
  } catch {
    return false;
  }
}

function exactSecretKeyDecryptCapability(
  reference: SecretReference,
  networkId: string,
): CapabilityRequirement | undefined {
  try {
    const keyPath = secretKeyPath(reference.name, reference.scope);
    const parsed = parseEncryptionResource(networkId);
    // Only the default network gives a secret a key of its own.
    if (parsed.kind !== "network" || parsed.network !== "default") return undefined;
    return {
      service: "tinycloud.encryption",
      path: formatKeyResource(parsed.networkId, keyPath),
      actions: ["tinycloud.encryption/decrypt"],
    };
  } catch {
    // Names or scopes past the key-path limit, reserved names, or ids that are not a network have no named key.
    return undefined;
  }
}

async function planSecretGetAuthorityAlternatives(
  context: RuntimeOperationContext,
  input: SecretsGetInput,
): Promise<readonly CapabilityAlternative[]> {
  const { reference, networkId } = resolveSecretPlanTargets(context, input);
  const exactKey = exactSecretKeyDecryptCapability(reference, networkId);
  if (exactKey === undefined) return [];
  return [
    {
      replaces: {
        service: "tinycloud.encryption",
        path: networkId,
        actions: ["tinycloud.encryption/decrypt"],
      },
      satisfiedBy: exactKey,
    },
  ];
}

async function planSecretGetRuntimeHints(
  context: RuntimeOperationContext,
  input: SecretsGetInput,
): Promise<readonly CapabilityRequirement[]> {
  const { reference, networkId } = resolveSecretPlanTargets(context, input);
  const exactKey = exactSecretKeyDecryptCapability(reference, networkId);
  return exactKey === undefined ? [] : [exactKey];
}

/** The owner's encryption network for this secret (TC-3284), named in the older-format outcome. */
function secretNetworkId(
  context: OperationContext,
  input: SecretsGetInput,
  reference: SecretReference,
): string {
  const node = context.runtime?.node;
  let networkSpace = reference.space;
  if (input.space === undefined) {
    try {
      networkSpace = operationSpaceResolver(node, context.summary.space)("secrets");
    } catch {
      // Definition-focused callers may omit authenticated identity metadata;
      // the runtime path supplies the owner space before production planning.
    }
  }
  return resolveEncryptionNetworkId(node, networkSpace);
}

async function executeSecretGet(
  context: OperationContext,
  input: SecretsGetInput,
): Promise<OperationExecutionOutcome<SecretsGetOutput>> {
  const reference = resolveSecretReferenceForOperation(
    input,
    context.runtime?.node,
    context.summary.space,
  );
  const node = context.runtime?.node as SecretReadingNode | undefined;
  if (node === undefined || typeof node.readSecret !== "function") {
    return {
      status: "error",
      error: operationError(
        "NODE_ERROR",
        "The TinyCloud node could not read the secret.",
        { retryable: true },
      ),
    };
  }

  let result: SecretReadResult;
  try {
    result = await node.readSecret({
      space: reference.space,
      name: reference.name,
      ...(reference.scope === undefined ? {} : { scope: reference.scope }),
    });
  } catch (error) {
    return {
      status: "error",
      error: routingOperationError(error) ?? operationError(
        "NODE_ERROR",
        "The TinyCloud node could not read the secret.",
        { retryable: true },
      ),
    };
  }

  // Resolved only for the older-format outcome: a plain read never needs the network id here.
  const network = (): string | undefined => {
    try {
      return secretNetworkId(context, input, reference);
    } catch {
      return undefined;
    }
  };
  return classifySecretRead(reference, result, context.runtime?.localOwner === true, network);
}

function classifySecretRead(
  reference: SecretReference,
  result: SecretReadResult,
  localOwner: boolean,
  network: () => string | undefined,
): OperationExecutionOutcome<SecretsGetOutput> {
  switch (result.status) {
    case "ok":
      return { status: "ok", output: { value: result.value } };
    case "not_found":
      return missingSecretOutcome(reference, localOwner);
    case "permission_required":
      return {
        status: "authority_required",
        missing: [result.hint as unknown as CapabilityRequirement],
        request: { requestId: "runtime-hint" },
        approval: {
          kind: "openkey",
          requestId: "runtime-hint",
          fallback: `${CLI_NAME} auth grant <request-artifact>`,
        },
      };
    case "legacy_envelope":
      return {
        status: "error",
        error: operationError(
          "SECRET_LEGACY_ENVELOPE",
          `${reference.name} is stored in the older format, which can be read only with access to all the owner's encrypted data. Ask the owner to run \`${CLI_NAME} secrets migrate\`, which gives it its own key.`,
          { details: secretErrorDetails(reference, network()) },
        ),
      };
    case "node_unreachable":
      return {
        status: "error",
        error: operationError(
          "NODE_NOT_RESPONDING",
          NODE_NOT_RESPONDING_MESSAGE,
          { retryable: true },
        ),
      };
    case "read_failed":
    case "corrupt_envelope":
      return {
        status: "error",
        error: operationError(
          "SECRET_READ_FAILED",
          "The secret ciphertext could not be read.",
        ),
      };
    case "decrypt_failed":
    case "invalid_payload":
      return {
        status: "error",
        error: operationError(
          "SECRET_DECRYPT_FAILED",
          "The secret could not be decrypted.",
        ),
      };
  }

  return {
    status: "error",
    error: operationError("SECRET_READ_FAILED", "The secret read failed."),
  };
}

/** Value-free details of a per-secret-key outcome: the secret and the decrypt an owner would approve for it. */
function secretErrorDetails(reference: SecretReference, decrypt: string | undefined): Readonly<Record<string, unknown>> {
  return {
    names: [reference.name],
    ...(reference.scope === undefined ? {} : { scope: reference.scope }),
    ...(decrypt === undefined ? {} : { decrypt }),
  };
}

/**
 * A missing secret: a `/request` link for the owner of the secret's space, or,
 * for a local identity or a secret no link can express, `KV_NOT_FOUND` with
 * the value-free recovery kind.
 */
function missingSecretOutcome(
  reference: SecretReference,
  localOwner: boolean,
): OperationExecutionOutcome<SecretsGetOutput> {
  const owner = ownerOfSpace(reference.space);
  const recovery = missingSecretRecovery({
    owner,
    local: localOwner,
    names: [reference.name],
    ...(reference.scope === undefined ? {} : { scope: reference.scope }),
  });
  if (recovery.kind === "add_secret") {
    const { setup } = recovery;
    return {
      status: "setup_required",
      setup: {
        kind: "secret_manager",
        action: setup.action,
        url: setup.url,
        names: setup.names,
        ...(setup.scope === undefined ? {} : { scope: setup.scope }),
        owner: setup.owner,
        secret: {
          name: reference.name,
          ...(reference.scope === undefined ? {} : { scope: reference.scope }),
          space: reference.space,
        },
        message: "Ask the owner to add this secret in Secret Manager, then retry the operation.",
      },
      requiresCallerInput: true,
    };
  }
  return {
    status: "error",
    error: operationError("KV_NOT_FOUND", recovery.hint, {
      details: {
        names: [reference.name],
        ...(reference.scope === undefined ? {} : { scope: reference.scope }),
        ...(owner === undefined ? {} : { owner }),
        recoveryKind: recovery.kind,
      },
    }),
  };
}

function resolveEncryptionNetworkId(node: unknown, space: string): string {
  const candidate = node as {
    getEncryptionNetworkIdForSpace?: (spaceId: string) => unknown;
    getDefaultEncryptionNetworkId?: () => unknown;
  };

  let scoped: unknown;
  try {
    scoped = candidate.getEncryptionNetworkIdForSpace?.(space);
  } catch {
    // A scoped resolver is optional and may fail for a non-primary space.
  }
  if (typeof scoped === "string" && scoped.length > 0) return scoped;

  let fallback: unknown;
  try {
    fallback = candidate.getDefaultEncryptionNetworkId?.();
  } catch {
    // Both local sources must fail before the operation reports unresolved.
  }
  if (typeof fallback === "string" && fallback.length > 0) return fallback;

  throw new OperationInvocationError(
    operationError(
      "ENCRYPTION_NETWORK_UNRESOLVED",
      "The encryption network for the target secrets space could not be resolved.",
    ),
  );
}

interface SecretReadingNode {
  readSecret(input: {
    space: string;
    name: string;
    scope?: string;
  }): Promise<SecretReadResult>;
  getEncryptionNetworkIdForSpace?: (spaceId: string) => unknown;
  getDefaultEncryptionNetworkId?: () => unknown;
}
