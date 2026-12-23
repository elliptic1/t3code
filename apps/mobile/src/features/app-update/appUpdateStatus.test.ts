import type { AppUpdateState } from "@t3tools/contracts/appUpdate";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { appUpdateStatus } from "./appUpdateStatus";

const now = new Date(2026, 11, 22, 18);
const today = new Date(2026, 11, 22, 9).toISOString();
const yesterday = new Date(2026, 11, 21, 23).toISOString();
const thread = { threadId: ThreadId.make("app-update:2"), startedAt: today };
const build = {
  key: "apk:0",
  threadId: thread.threadId,
  name: "T3 Code.apk",
  sizeBytes: 1,
  publishedAt: today,
};
const nothing = { readyKey: null, skippedKey: null };

it.each<
  [
    string,
    Partial<AppUpdateState>,
    Partial<Parameters<typeof appUpdateStatus>[0]>,
    ReturnType<typeof appUpdateStatus>,
  ]
>([
  ["nothing built and an older app", {}, {}, "available"],
  ["an app built today", {}, { installedBuildTimestamp: today }, "current"],
  ["a thread still working", { thread }, { working: true }, "building"],
  ["a published build the phone lacks", { thread, build }, { working: true }, "downloading"],
  [
    "a downloaded build",
    { thread, build },
    { downloaded: { readyKey: "apk:0", skippedKey: null } },
    "ready",
  ],
  [
    "a build that is already installed",
    { thread, build },
    { downloaded: { readyKey: null, skippedKey: "apk:0" }, installedBuildTimestamp: today },
    "current",
  ],
  ["a thread that ended today without a build", { thread }, {}, "stopped"],
  [
    "a thread that ended without a build on an earlier day",
    { thread: { ...thread, startedAt: yesterday } },
    {},
    "available",
  ],
  [
    "yesterday's installed build",
    { thread: { ...thread, startedAt: yesterday }, build },
    { downloaded: { readyKey: null, skippedKey: "apk:0" } },
    "available",
  ],
])("%s", (_name, state, overrides, expected) => {
  expect(
    appUpdateStatus({
      state: { thread: null, build: null, pollUrl: "/poll", ...state },
      downloaded: nothing,
      working: false,
      installedBuildTimestamp: yesterday,
      now,
      ...overrides,
    }),
  ).toBe(expected);
});
