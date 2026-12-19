import { setDefaultEmailVerifier } from './invites.js';
import { defaultEmailProofVerifier } from './private-me.js';
setDefaultEmailVerifier(defaultEmailProofVerifier);

export * from './contract.js';
export {
  ownerWorkspace,
  rebindOwnerWorkspace,
  agentWorkspace,
  agentWorkspaceFromInvite,
  parseInvitation,
  TASK_STATES as ENGINE_TASK_STATES,
  type Agent,
  type OwnerWorkspace,
  type WorkspaceOptions,
} from './engine.js';
export * from './backup.js';
export * from './capabilities.js';
export * from './commits.js';
export { kvTransport } from './transport.js';
export { browserVault } from './browser-vault.js';
export { pendingInvitations, type Candidate } from './discovery.js';
export * from './ports.js';
export * from './invites.js';
export * from './private-me.js';
export {
  ownerAccess,
  agentAccessWith,
  openClaimAccessWith,
  openInviteExternalAccessWith,
  channelPermissions,
  inviteClaimPermissions,
  inviteAdmitterPermissions,
  inviteExternalPermissions,
  exactAdmitterScope,
  exactClaimScope,
  exactInviteExternalScope,
  verifyGrant,
  verifyAdmitterTicket,
  verifyClaimTicket,
  verifyInviteExternalTicket,
  decodeDelegation,
  encodeDelegation,
  AccessError,
  GRANT_EXPIRY_MS,
  INVITE_GRANT_EXPIRY_MS,
  MIN_GRANT_MS,
  STATUS_TTL_MS,
} from './access.js';
export { agentAccess, claimAccess, inviteExternalAccess, nodeDelegatedHooksFactory } from './node-access.js';
export { delivery, streamKey, commitKey, commitSlotKey } from './delivery.js';
export { transferHistory, exportHistoryArchive, importHistoryArchive, type HistoryTransfer, type HistoryArchive } from './history.js';
export * as mls from './mls.js';
export {
  verifyWebhook,
  WebhookIdStore,
  WEBHOOK_TOLERANCE_SECONDS,
  WEBHOOK_ID_STORE_MAX,
  type VerifyOptions as WebhookVerifyOptions,
  type WebhookIdSet,
  type WebhookHeaders,
} from './webhook.js';
