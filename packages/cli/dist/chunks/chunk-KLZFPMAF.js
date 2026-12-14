import {
  cliRegistryVerdictCache
} from "./chunk-ZEZ2XNH6.js";

// src/lib/operations.ts
import { invokeOperation as invokeCoreOperation } from "@tinycloud/operations";
import { invokeSecretsGetWithLocalAuthorityRetry as invokeCoreSecretsGetWithLocalAuthorityRetry } from "@tinycloud/operations/cli-runtime";
function invokeOperation(operationId, operationVersion, target, input) {
  return invokeCoreOperation(operationId, operationVersion, target, input, void 0, cliRegistryVerdictCache);
}
function invokeSecretsGetWithLocalAuthorityRetry(target, input) {
  return invokeCoreSecretsGetWithLocalAuthorityRetry(target, input, cliRegistryVerdictCache);
}

export {
  invokeOperation,
  invokeSecretsGetWithLocalAuthorityRetry
};
//# sourceMappingURL=chunk-KLZFPMAF.js.map