// One-line recovery messages for state from older Courier versions. There is no compatibility code:
// the old shapes are recognised only to say what to do next.
export const OLD_VAULT_MESSAGE='This Courier profile is from an older Courier version. Run `courier connect --profile <name> --reset` to set it up again.'
export const STALE_REQUEST_MESSAGE="This connect request was started by an older Courier and can't be finished. Run `courier connect --profile <name> --reset` to start a new one."
/** The recovery line for a stored vault, or undefined when it is a current (v5) vault. */
export function legacyVaultMessage(raw:unknown,profile='<name>'):string|undefined{
  if(!raw||typeof raw!=='object')return undefined
  const v=(raw as {v?:unknown}).v
  if(typeof v==='number'&&v<5)return OLD_VAULT_MESSAGE.replace('<name>',profile)
  return undefined
}
