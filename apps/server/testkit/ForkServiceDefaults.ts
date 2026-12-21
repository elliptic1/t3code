// oxlint-disable t3code/no-mock-soup-in-tests -- fork-only services most server tests never reach; tests that do provide real ones.
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ArtifactRpc from "../src/artifacts/rpc.ts";
import * as Artifacts from "../src/artifacts/ThreadArtifactService.ts";
import * as ClientLogs from "../src/diagnostics/ClientLogs.ts";
import * as VoiceHistory from "../src/voice/history.ts";
import * as WorkflowService from "../src/workflows/WorkflowService.ts";

const unusedMethod = () => Effect.die("unused");
const unusedStreamMethod = () => Stream.die("unused");

// Fork-only services the RPC layer needs; tests that reach them provide real ones.
export const layerForkServiceDefaults = Layer.mergeAll(
  Layer.succeed(
    WorkflowService.WorkflowService,
    WorkflowService.WorkflowService.of({
      list: unusedMethod,
      get: unusedMethod,
      subscribe: unusedStreamMethod,
      create: unusedMethod,
      control: unusedMethod,
      claim: unusedMethod,
      report: unusedMethod,
      drain: unusedMethod,
    }),
  ),
  Layer.succeed(VoiceHistory.VoiceHistory, VoiceHistory.VoiceHistory.of({ sync: unusedMethod })),
  Layer.succeed(
    ClientLogs.ClientLogs,
    ClientLogs.ClientLogs.of({
      upload: unusedMethod,
      requests: unusedStreamMethod,
      read: unusedMethod,
    }),
  ),
  ArtifactRpc.layer.pipe(
    Layer.provideMerge(
      Layer.succeed(
        Artifacts.ThreadArtifactService,
        Artifacts.ThreadArtifactService.of({
          list: unusedMethod,
          subscribe: unusedStreamMethod,
          publish: unusedMethod,
          rename: unusedMethod,
          remove: unusedMethod,
          createUploadUrl: unusedMethod,
          upload: unusedMethod,
          createDownloadUrl: unusedMethod,
          resolveDownload: unusedMethod,
          cleanupDeletedThread: unusedMethod,
        }),
      ),
    ),
  ),
);
