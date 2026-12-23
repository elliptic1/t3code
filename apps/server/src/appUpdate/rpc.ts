import { AppUpdateRpcGroup, WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import { RpcInstrumentation } from "../observability/RpcInstrumentation.ts";
import * as AppUpdate from "./AppUpdateService.ts";

// Separate for the same reason as artifacts/rpc.ts.
const group = AppUpdateRpcGroup.middleware(RpcInstrumentation);
export const layer = group.toLayer(
  Effect.map(AppUpdate.AppUpdateService, (updates) =>
    group.of({
      [WS_METHODS.appUpdateSubscribe]: () => updates.subscribe,
      [WS_METHODS.appUpdateStart]: () => updates.start,
    }),
  ),
);
