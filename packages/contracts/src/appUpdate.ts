import * as Schema from "effect/Schema";
import { NonNegativeInt, ThreadId } from "./baseSchemas.ts";

/** Threads the mobile app's update button starts. Their newest APK artifact is the offered build. */
export const APP_UPDATE_THREAD_PREFIX = "app-update:";
export const isAppUpdateThreadId = (id: string) => id.startsWith(APP_UPDATE_THREAD_PREFIX);

export const AppUpdateBuild = Schema.Struct({
  /** Changes whenever the APK's bytes can. */
  key: Schema.String,
  threadId: ThreadId,
  name: Schema.String,
  sizeBytes: NonNegativeInt,
  publishedAt: Schema.String,
});
export const AppUpdateState = Schema.Struct({
  /** The newest update thread, running or not. */
  thread: Schema.NullOr(Schema.Struct({ threadId: ThreadId, startedAt: Schema.String })),
  build: Schema.NullOr(AppUpdateBuild),
  /** Signed, so the phone can look for a finished build while the app is closed. */
  pollUrl: Schema.String,
});
export type AppUpdateState = typeof AppUpdateState.Type;
export const AppUpdateStartResult = Schema.Struct({ threadId: ThreadId });
/** What `pollUrl` answers once there is a build. */
export const AppUpdateDownload = Schema.Struct({ key: Schema.String, url: Schema.String });

export class AppUpdateError extends Schema.TaggedError<AppUpdateError>()("AppUpdateError", {
  reason: Schema.Literals(["unavailable", "no_model", "launch", "invalid_token", "storage"]),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    switch (this.reason) {
      case "unavailable":
        return "This server is not set up to build app updates.";
      case "no_model":
        return "Choose a default model for the T3 Code project, then try again.";
      case "launch":
        return "Could not start the update thread.";
      case "invalid_token":
        return "The update link is invalid or expired.";
      case "storage":
        return "Could not read the app update.";
    }
  }
}
