import { setEmailVerifier } from './v2/invite.js'
import { defaultEmailProofVerifier } from './v2/email.js'
setEmailVerifier(defaultEmailProofVerifier)

export * from './contract.js'
export { browserVault } from './browser-vault.js'
export * from './ports.js'
export * as mls from './mls.js'
export {
  verifyWebhook, WebhookIdStore, WEBHOOK_TOLERANCE_SECONDS, WEBHOOK_ID_STORE_MAX,
  type VerifyOptions as WebhookVerifyOptions, type WebhookIdSet, type WebhookHeaders,
} from './webhook.js'
export * from './v2/index.js'
export type { InviteMode, Room } from './contract.js'
export * as v2 from './v2/index.js'
