// Hook service shape shared by the Node and browser Courier runtimes.
export interface HookEventLike {
  type:string;space:string;service:string;ability:string;path?:string;actor:string;epoch:string;eventIndex:number;timestamp:string
}
export interface HooksLike {
  subscribe(
    subscriptions:Array<{space:string;service:'kv';pathPrefix?:string;abilities?:string[]}>,
    options?:{ttlSeconds?:number;signal?:AbortSignal;onReady?:()=>void},
  ):AsyncIterable<HookEventLike>
}
