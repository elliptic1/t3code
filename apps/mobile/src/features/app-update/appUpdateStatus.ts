import type { AppUpdateState } from "@t3tools/contracts/appUpdate";

/** Builds this phone has already fetched, by `AppUpdateBuild.key`. */
export interface DownloadedAppUpdate {
  /** Downloaded and newer than the running app. */
  readonly readyKey: string | null;
  /** Fetched, but not newer than the running app. */
  readonly skippedKey: string | null;
}

export type AppUpdateStatus =
  | "ready"
  | "downloading"
  | "building"
  /** The last update thread, started today, ended without a new build. */
  | "stopped"
  /** The running app was built today. */
  | "current"
  | "available";

function isSameDay(iso: unknown, now: Date): boolean {
  return typeof iso === "string" && new Date(iso).toDateString() === now.toDateString();
}

export function appUpdateStatus(input: {
  readonly state: AppUpdateState;
  readonly downloaded: DownloadedAppUpdate;
  readonly working: boolean;
  readonly installedBuildTimestamp: unknown;
  readonly now: Date;
}): AppUpdateStatus {
  const { state, downloaded } = input;
  if (downloaded.readyKey !== null) return "ready";
  if (state.build !== null && state.build.key !== downloaded.skippedKey) return "downloading";
  if (input.working) return "building";
  if (
    state.thread !== null &&
    state.build?.threadId !== state.thread.threadId &&
    isSameDay(state.thread.startedAt, input.now)
  )
    return "stopped";
  return isSameDay(input.installedBuildTimestamp, input.now) ? "current" : "available";
}
