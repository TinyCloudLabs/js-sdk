import { expect, test } from "bun:test";
import { TinyCloudNode } from "./TinyCloudNode";

// TC-3617: `onAcceptedInvocation` tells the hosted MCP that the node accepted a signed /invoke. A caller's observer
// must never change what the SDK returns.

type Report = (url: string, init: RequestInit | undefined, response: Response) => void;

function reporter(observe: (() => void) | undefined): Report {
  const report: unknown = Reflect.get(TinyCloudNode.prototype, "reportAcceptedInvocation");
  if (typeof report !== "function") throw new Error("reportAcceptedInvocation is missing");
  const node = Object.create(TinyCloudNode.prototype);
  node.config = { onAcceptedInvocation: observe };
  return (url, init, response) => report.call(node, url, init, response);
}

const signed = { method: "POST", headers: { Authorization: "signed" } };

test("a signed /invoke the node accepted is reported once; refusals, reads and unsigned requests are not", () => {
  let reported = 0;
  const report = reporter(() => { reported += 1; });
  report("https://node.test/invoke", signed, new Response("{}", { status: 200 }));
  expect(reported).toBe(1);
  report("https://node.test/invoke", signed, new Response("no", { status: 401 }));
  report("https://node.test/invoke", { method: "GET", headers: signed.headers }, new Response("{}"));
  report("https://node.test/invoke", { method: "POST" }, new Response("{}"));
  report("https://node.test/other", signed, new Response("{}"));
  expect(reported).toBe(1);
});

test("a throwing observer does not change the accepted response", () => {
  const report = reporter(() => { throw new Error("observer failed"); });
  const response = new Response("{}", { status: 200 });
  expect(() => report("https://node.test/invoke", signed, response)).not.toThrow();
  expect(response.ok).toBe(true);
});
