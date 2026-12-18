import {
  registerShareCommand
} from "./chunk-GW25DPGJ.js";
import "./chunk-W7NC74ZX.js";

// src/share/register.ts
function selectedShareProfile() {
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--profile" || value === "-p") return args[index + 1];
    if (value?.startsWith("--profile=")) return value.slice("--profile=".length);
  }
  return process.env.TC_PROFILE;
}
function registerConfiguredShareCommand(program) {
  let configured = false;
  program.hook("preAction", async (_hookedCommand, actionCommand) => {
    if (configured) return;
    let current = actionCommand;
    while (current && current.name() !== "share") current = current.parent;
    if (!current) return;
    configured = true;
    const [
      { ProfileManager },
      { configureShareCommandServices },
      { createShareAuthorityAdapters },
      { approveEmailInviteKey }
    ] = await Promise.all([
      import("./profiles-3HEK46RN.js"),
      import("./share-LJFFNIV4.js"),
      import("./adapters-WRLKNGME.js"),
      import("./invite-approval-QYEYHZQA.js")
    ]);
    const shareAuthority = createShareAuthorityAdapters({
      profileName: async () => selectedShareProfile() ?? (await ProfileManager.getConfig()).defaultProfile,
      fetchFn: globalThis.fetch,
      approveEmailInviteKey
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
      shortLinkInvitations: true
    });
  });
  registerShareCommand(program);
}
export {
  registerConfiguredShareCommand
};
//# sourceMappingURL=register-ETBIPPX6.js.map