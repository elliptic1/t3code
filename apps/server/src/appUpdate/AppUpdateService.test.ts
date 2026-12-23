import { expect, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as SqlClient from "effect/sql/SqlClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Artifacts from "../artifacts/ThreadArtifactService.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { layerAppUpdateRoute, layerArtifactDownloadRoute } from "../http.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as Persistence from "../persistence/Sqlite.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as AppUpdate from "./AppUpdateService.ts";

const APK = "application/vnd.android.package-archive";
const projectId = ProjectId.make("t3code");

const insertThread = Effect.fn("insertThread")(function* (threadId: string, createdAt: string) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO orchestration_v2_projection_threads ${sql.insert({
    thread_id: threadId,
    project_id: projectId,
    title: "Thread",
    default_provider: "codex",
    runtime_mode: "full-access",
    interaction_mode: "default",
    created_at: createdAt,
    updated_at: createdAt,
    payload_json: "{}",
  })}`;
});

const publish = Effect.fn("publish")(function* (threadId: string, name: string, mimeType = APK) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const sourcePath = path.join(config.stateDir, "source.apk");
  yield* fs.writeFileString(sourcePath, name);
  const artifacts = yield* Artifacts.ThreadArtifactService;
  yield* artifacts.publish({ threadId: ThreadId.make(threadId), sourcePath, name, mimeType });
});

const status = Ref.makeUnsafe<"running" | "completed">("running");

/** Launches write the thread row, as the real service does, and run until `status` says otherwise. */
const layerLaunch = Layer.effect(
  ThreadLaunch.ThreadLaunchService,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    return {
      launch: (input: ThreadLaunch.ThreadLaunchInput) =>
        insertThread(input.threadId!, "2026-12-22T10:00:00.000Z").pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.orDie,
          Effect.as({ threadId: input.threadId! }),
        ),
    } as unknown as ThreadLaunch.ThreadLaunchService["Service"];
  }),
);

const makeLayer = (appUpdateProject: string | undefined) =>
  AppUpdate.layer.pipe(
    Layer.provideMerge(Artifacts.layer),
    Layer.provideMerge(layerLaunch),
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(ThreadManagement.ThreadManagementService, {
          getThreadShell: (threadId: ThreadId) =>
            Effect.map(Ref.get(status), (current) => ({
              id: threadId,
              deletedAt: null,
              status: current,
              pendingBackgroundTasks: [],
            })),
        } as unknown as ThreadManagement.ThreadManagementService["Service"]),
        Layer.succeed(ProjectService.ProjectService, {
          getByWorkspaceRoot: (root: string) =>
            Effect.succeed(root === "/t3code" ? Option.some({ id: projectId }) : Option.none()),
        } as unknown as ProjectService.ProjectService["Service"]),
        ServerSettings.layerTest({
          defaultModelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "model" },
        }),
        Layer.succeed(ProviderRegistry.ProviderRegistry, {
          getProviders: Effect.succeed([]),
        } as unknown as ProviderRegistry.ProviderRegistry["Service"]),
      ),
    ),
    Layer.provideMerge(ServerSecretStore.layer),
    Layer.provideMerge(Persistence.layerMemory),
    Layer.provideMerge(
      Layer.effect(
        ServerConfig.ServerConfig,
        Effect.map(ServerConfig.ServerConfig, (config) =>
          ServerConfig.make({ ...config, appUpdateProject }),
        ),
      ).pipe(Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-app-update-" }))),
    ),
    Layer.provideMerge(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
  );

const current = Effect.gen(function* () {
  const service = yield* AppUpdate.AppUpdateService;
  return Option.getOrThrow(yield* Stream.runHead(service.subscribe));
});

it.effect("starts one update at a time and another once it has ended", () =>
  Effect.gen(function* () {
    yield* Ref.set(status, "running");
    const service = yield* AppUpdate.AppUpdateService;
    const [first, again] = yield* Effect.all([service.start, service.start], {
      concurrency: "unbounded",
    });
    expect(again.threadId).toBe(first.threadId);
    expect((yield* current).thread?.threadId).toBe(first.threadId);
    yield* Ref.set(status, "completed");
    expect((yield* service.start).threadId).not.toBe(first.threadId);
  }).pipe(Effect.provide(makeLayer("/t3code"))),
);

it.effect("refuses to start on a server that is not set up for it", () =>
  Effect.gen(function* () {
    const service = yield* AppUpdate.AppUpdateService;
    expect((yield* Effect.flip(service.start)).reason).toBe("unavailable");
  }).pipe(Effect.provide(makeLayer(undefined))),
);

it.effect("offers only APKs that update threads published, through a signed expiring link", () =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* HttpRouter.serve(Layer.mergeAll(layerAppUpdateRoute, layerArtifactDownloadRoute), {
        disableListenLog: true,
        disableLogger: true,
      }).pipe(Layer.build);
      const client = yield* HttpClient.HttpClient;
      yield* insertThread("app-update:1", "2026-12-22T10:00:00.000Z");
      yield* insertThread("someone-else", "2026-12-22T11:00:00.000Z");
      yield* publish("someone-else", "other.apk");
      yield* publish("app-update:1", "build.log", "text/plain");
      const before = yield* current;
      expect(before.build).toBeNull();
      expect((yield* client.get(before.pollUrl)).status).toBe(204);

      yield* publish("app-update:1", "update.apk");
      const after = yield* current;
      expect(after.build).toMatchObject({ name: "update.apk", threadId: "app-update:1" });
      const polled = (yield* (yield* client.get(before.pollUrl)).json) as {
        key: string;
        url: string;
      };
      expect(polled.key).toBe(after.build?.key);
      expect(yield* (yield* client.get(polled.url)).text).toBe("update.apk");

      expect((yield* client.get(`${before.pollUrl}x`)).status).toBe(404);
      yield* TestClock.adjust("4 days");
      expect((yield* client.get(before.pollUrl)).status).toBe(404);
    }),
  ).pipe(Effect.provide(Layer.mergeAll(makeLayer("/t3code"), NodeHttpServer.layerTest))),
);
