// The Worker `workerd test` runs in no-redirect.test.ts.
import { sendShareRequests } from "./redirect-requests.js";

export default {
  async test(_controller: unknown, env: { readonly BASE: string }): Promise<void> {
    console.log(`RESULT ${JSON.stringify(await sendShareRequests(env.BASE))}`);
  },
};
