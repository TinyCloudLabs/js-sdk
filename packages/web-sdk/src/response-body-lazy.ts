import type * as ResponseBodyModule from "@tinycloud/sdk-services/internal/response-body";

type ResponseBody = typeof ResponseBodyModule;

let loading: Promise<ResponseBody> | undefined;

// Every node request already loads the lane chunk, so the eager root defers response ownership to it.
function load(): Promise<ResponseBody> {
  return loading ??= import("./request-priority-entry").catch((error) => {
    loading = undefined;
    throw error;
  });
}

export const usingResponse: ResponseBody["usingResponse"] = (acquire, consume) =>
  load().then((body) => body.usingResponse(acquire, consume));

export const discardResponse: ResponseBody["discardResponse"] = (response) =>
  load().then((body) => body.discardResponse(response));
