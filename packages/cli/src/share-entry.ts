import type { Command } from "commander";
import { ProfileManager } from "./config/profiles.js";
import { configureShareCommandServices, registerShareCommand } from "./commands/share.js";
import { createShareAuthorityAdapters } from "./share/adapters.js";
import { approveEmailInviteKey } from "./share/invite-approval.js";

function selectedShareProfile(): string | undefined {
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--profile" || value === "-p") return args[index + 1];
    if (value?.startsWith("--profile=")) return value.slice("--profile=".length);
  }
  return process.env.TC_PROFILE;
}

/** Wire live Share adapters and services once the Share or full command graph loads. */
export function configureShareServices(): void {
  const shareAuthority = createShareAuthorityAdapters({
    profileName: async () => selectedShareProfile() ?? (await ProfileManager.getConfig()).defaultProfile,
    fetchFn: globalThis.fetch,
    approveEmailInviteKey,
  });
  configureShareCommandServices({
    targetAdapter: shareAuthority.targetAdapter,
    records: shareAuthority.records,
    delivery: shareAuthority.delivery,
    assertDomainDelivery: shareAuthority.assertDomainDelivery,
    revocation: shareAuthority.revocation,
    nativeReader: shareAuthority.nativeReader,
    artifactStore: shareAuthority.artifactStore,
    links: shareAuthority.links,
    renewBearer: shareAuthority.renewBearer,
    shortLinkInvitations: true,
  });
}

/** Configure Share services and register the `share` command tree. */
export function registerConfiguredShareCommand(program: Command): void {
  configureShareServices();
  registerShareCommand(program);
}
