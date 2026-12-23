import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { requireOptionalNativeModule, type NativeModule } from "expo";
import Constants from "expo-constants";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Alert } from "react-native";

import type { AppBarAction } from "../../components/ui/AppBar.types";
import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { ensureNotificationPermission } from "../../lib/attachmentDownload";
import { useServerConfigs, useThreadShell } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { usePreparedConnection } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { appUpdateStatus, type AppUpdateStatus, type DownloadedAppUpdate } from "./appUpdateStatus";

declare class AppUpdateNativeModule extends NativeModule<{
  onAppUpdateChange(state: DownloadedAppUpdate): void;
}> {
  watchAppUpdate(pollUrl: string, expected: boolean): Promise<void>;
  getAppUpdate(): Promise<DownloadedAppUpdate>;
  installAppUpdate(): Promise<void>;
}

const native = requireOptionalNativeModule<AppUpdateNativeModule>("T3NativeControls");

/** What this phone has downloaded; pending until the native side answers. */
const downloadedAppUpdateAtom = Atom.make<AsyncResult.AsyncResult<DownloadedAppUpdate>>((get) => {
  if (native === null) return AsyncResult.initial();
  const subscription = native.addListener("onAppUpdateChange", (state) =>
    get.setSelf(AsyncResult.success(state)),
  );
  get.addFinalizer(() => subscription.remove());
  void native.getAppUpdate().then((state) => get.setSelf(AsyncResult.success(state)));
  return AsyncResult.initial();
}).pipe(Atom.keepAlive, Atom.withLabel("mobile-app-update:downloaded"));

const ICONS: Record<AppUpdateStatus, AppSymbolName> = {
  ready: "tray.and.arrow.down",
  downloading: "arrow.down",
  building: "hammer",
  stopped: "arrow.down.circle",
  current: "arrow.down.circle",
  available: "arrow.down.circle",
};

/** The one-tap app update in the thread list's header, when a server is set up to build it. */
export function useAppUpdateAction(): AppBarAction | null {
  const gt = useGT();
  const selectDetail = useSelectWorkspaceDetail();
  const configs = useServerConfigs();
  let environmentId: EnvironmentId | null = null;
  for (const [id, config] of configs) {
    if (config.environment.capabilities.appUpdate === true) {
      environmentId = id;
      break;
    }
  }
  const { data: state } = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.appUpdateLive({ environmentId, input: {} }),
  );
  const connection = usePreparedConnection(environmentId);
  const downloaded = Option.getOrNull(AsyncResult.value(useAtomValue(downloadedAppUpdateAtom)));
  const thread = useThreadShell(
    environmentId === null || state?.thread == null
      ? null
      : scopeThreadRef(environmentId, state.thread.threadId),
  );
  const start = useAtomCommand(serverEnvironment.startAppUpdate);
  const [starting, setStarting] = useState(false);
  const [installing, setInstalling] = useState(false);

  const working = starting || (thread !== null && isThreadWorking(thread));
  const pollUrl =
    state === null || Option.isNone(connection)
      ? null
      : new URL(state.pollUrl, connection.value.httpBaseUrl).href;
  // The server signs a new link with every change, a published build included.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands Android the link its background job checks for a build
  useEffect(() => {
    if (pollUrl !== null) void native?.watchAppUpdate(pollUrl, working);
  }, [pollUrl, working]);

  if (environmentId === null || state === null || downloaded === null) return null;
  const updateEnvironmentId = environmentId;
  const statusAt = (now: Date) =>
    appUpdateStatus({
      state,
      downloaded,
      working,
      installedBuildTimestamp: Constants.expoConfig?.extra?.buildTimestamp,
      now,
    });
  // Only a tap depends on the date: the statuses it separates look the same.
  const shown = statusAt(new Date(0));

  const fail = (cause: unknown) =>
    Alert.alert(
      gt`Couldn’t update T3 Code`,
      cause instanceof Error ? cause.message : String(cause),
    );
  const openThread = (threadId: ThreadId) =>
    selectDetail({
      name: "Thread",
      params: { environmentId: String(updateEnvironmentId), threadId: String(threadId) },
    });
  const startUpdate = () => {
    setStarting(true);
    // The build finishes long after this tap, so a notification is how it reaches the user.
    void ensureNotificationPermission()
      .then(() => start({ environmentId: updateEnvironmentId, input: {} }))
      .then((result) => {
        if (result._tag === "Failure") fail(squashAtomCommandFailure(result));
      }, fail)
      .then(() => setStarting(false));
  };
  const install = () => {
    setInstalling(true);
    void native
      ?.installAppUpdate()
      .catch(fail)
      .then(() => setInstalling(false));
  };

  const labels: Record<AppUpdateStatus, string> = {
    ready: gt`Install the app update`,
    downloading: gt`Downloading the app update`,
    building: gt`Building the app update`,
    stopped: gt`Update the app`,
    current: gt`Update the app`,
    available: gt`Update the app`,
  };
  const onPress = () => {
    const threadId = state.thread?.threadId;
    const openAction =
      threadId === undefined
        ? []
        : [{ text: gt`Open thread`, onPress: () => openThread(threadId) }];
    switch (statusAt(new Date())) {
      case "ready":
        install();
        return;
      case "available":
        startUpdate();
        return;
      case "building":
        if (threadId !== undefined) openThread(threadId);
        return;
      case "downloading":
        Alert.alert(
          gt`Downloading the app update`,
          gt`You can leave the app. A notification appears when it is ready to install.`,
        );
        return;
      case "stopped":
        Alert.alert(gt`The last update ended without a new version`, undefined, [
          { text: gt`Cancel`, style: "cancel" },
          ...openAction,
          { text: gt`Try again`, onPress: startUpdate },
        ]);
        return;
      case "current":
        Alert.alert(gt`You already have today’s version`, undefined, [
          { text: gt`Cancel`, style: "cancel" },
          { text: gt`Update again`, onPress: startUpdate },
        ]);
    }
  };
  return {
    accessibilityLabel: labels[shown],
    icon: ICONS[shown],
    prominent: shown === "ready",
    disabled: starting || installing,
    onPress,
  };
}
