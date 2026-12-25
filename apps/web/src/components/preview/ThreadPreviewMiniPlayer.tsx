import { GripHorizontal, PanelRightIcon, PictureInPicture2, XIcon } from "lucide-react";
import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";

import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { previewPdfAssetUrl } from "@t3tools/shared/preview";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useLayoutEffect,
} from "react";
import { useMessages, T, useGT } from "gt-react";

import { useChatCanvas } from "../chat/ChatCanvasContext";
import { BrowserSurfaceSlot } from "~/browser/BrowserSurfaceSlot";
import {
  findActiveBrowserRecordingRuntimeTabId,
  useActiveBrowserRecordingTabIds,
} from "~/browser/browserRecording";
import type { BrowserViewportResizeDirection } from "~/browser/browserViewportLayout";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { type ServerBrowserHandle, ServerBrowserSurface } from "~/browser/ServerBrowserSurface";
import {
  closeServerPictureInPicture,
  openServerPictureInPicture,
  serverPictureInPictureKey,
  supportsServerPictureInPicture,
  useServerPictureInPictureKey,
} from "~/browser/serverPictureInPicture";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import { useOwnerWindow } from "~/lib/ownerWindow";
import {
  type PreviewMiniPlayerSize,
  type PreviewMiniPlayerSource,
  type PreviewMiniPlayerState,
  browserMiniPlayerSource,
  previewMiniPlayerSourceKey,
  previewMiniPlayerSourceThreadRef,
  usePreviewMiniPlayerStore,
} from "~/previewMiniPlayerStore";
import { whenPreviewTabKnown } from "~/previewStateStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { useDeviceState } from "~/state/device";

import { deviceStreamScreenAtom } from "../device/deviceStreamScreen";
import { DeviceStreamView } from "../device/DeviceStreamView";
import { previewBridge } from "./previewBridge";
import { PreviewUnreachable } from "./PreviewUnreachable";
import { showPreviewPopup } from "./showPreviewPopup";
import { startPreviewMiniPlayerGesture } from "./previewMiniPlayerGesture";
import { settlePreviewMiniPlayerResize } from "./previewMiniPlayerGesture";
import {
  clampPreviewMiniPlayerPosition,
  resizePreviewMiniPlayer,
  PREVIEW_MINI_PLAYER_CORNER_RADIUS,
  PREVIEW_MINI_PLAYER_HEADER_HEIGHT,
  PREVIEW_MINI_PLAYER_WEBVIEW_Z_INDEX,
  type PreviewMiniPlayerFrame,
  type PreviewMiniPlayerSourceSize,
  resolveDeviceMiniPlayerCornerRadius,
  resolveDeviceMiniPlayerSourceSize,
} from "./previewMiniPlayerLayout";
import {
  miniPlayerDeviceViewId,
  streamedSourceKey,
  useBrowserMiniPlayerSource,
  useControlBarHeight,
  useHeldSourceSize,
  useStreamedSourceSize,
} from "./threadPreviewMiniPlayerState";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

// A touch that travels less than this is a tap on the handle, not a drag.
const HANDLE_TAP_SLOP_PX = 6;

interface Props {
  readonly threadRef: ScopedThreadRef;
  readonly miniPlayer: PreviewMiniPlayerState;
}

const frameCornerRadius = () => PREVIEW_MINI_PLAYER_CORNER_RADIUS;

const RESIZE_HANDLES: ReadonlyArray<{
  readonly direction: BrowserViewportResizeDirection;
  readonly className: string;
}> = [
  { direction: "north", className: "inset-x-0 -top-1 h-2 cursor-ns-resize" },
  { direction: "south", className: "inset-x-0 -bottom-1 h-2 cursor-ns-resize" },
  { direction: "west", className: "inset-y-0 -left-1 w-2 cursor-ew-resize" },
  { direction: "east", className: "inset-y-0 -right-1 w-2 cursor-ew-resize" },
  { direction: "northwest", className: "-left-2 -top-2 size-4 cursor-nwse-resize" },
  { direction: "northeast", className: "-right-2 -top-2 size-4 cursor-nesw-resize" },
  { direction: "southwest", className: "-bottom-2 -left-2 size-4 cursor-nesw-resize" },
  { direction: "southeast", className: "-bottom-2 -right-2 size-4 cursor-nwse-resize" },
];

export function ThreadPreviewMiniPlayer({ threadRef, miniPlayer }: Props) {
  const { source } = miniPlayer;
  return source.kind === "browser" ? (
    <BrowserMiniPlayer
      key={source.tabId}
      threadRef={threadRef}
      tabId={source.tabId}
      miniPlayer={miniPlayer}
    />
  ) : (
    <DeviceMiniPlayer
      key={previewMiniPlayerSourceKey(source)}
      threadRef={threadRef}
      source={source}
      miniPlayer={miniPlayer}
    />
  );
}

function BrowserMiniPlayer({
  threadRef: hostRef,
  tabId,
  miniPlayer,
}: Props & { readonly tabId: string }) {
  const m = useMessages();
  const gt = useGT();
  const threadRef = previewMiniPlayerSourceThreadRef(hostRef, miniPlayer.source);
  const foreign = threadRef !== hostRef;
  const httpBaseUrl = useEnvironmentHttpBaseUrl(threadRef.environmentId);
  const { serverEpoch, snapshot, desktopOverlay, serverTab, sourceSize } =
    useBrowserMiniPlayerSource(threadRef, tabId);
  const runtimeTabId = previewRuntimeTabId(threadRef, serverEpoch, tabId);
  const recordingTabIds = useActiveBrowserRecordingTabIds();
  const recording =
    recordingTabIds.has(runtimeTabId) ||
    findActiveBrowserRecordingRuntimeTabId(threadRef, tabId) !== null;
  const serverSurfaceRef = useRef<ServerBrowserHandle | null>(null);
  const serverPictureInPicture =
    useServerPictureInPictureKey() === serverPictureInPictureKey(threadRef.threadId, tabId);
  const viewportKey = streamedSourceKey(
    threadRef,
    previewMiniPlayerSourceKey(browserMiniPlayerSource(tabId)),
  );

  const openInPanel = () => {
    usePreviewMiniPlayerStore.getState().close(hostRef);
    useRightPanelStore.getState().openBrowser(hostRef, tabId);
  };

  const toggleNativePictureInPicture = async () => {
    try {
      if (serverTab) {
        if (serverPictureInPicture) closeServerPictureInPicture();
        else
          await openServerPictureInPicture({
            ...threadRef,
            tabId,
            seed: serverSurfaceRef.current?.canvas() ?? null,
          });
      } else if (previewBridge) {
        const operation = desktopOverlay?.pictureInPicture
          ? previewBridge.pictureInPicture.close
          : previewBridge.pictureInPicture.open;
        await operation(runtimeTabId);
      }
    } catch (error) {
      toastManager.add({
        type: "error",
        title: serverTab ? gt`Unable to pop out preview` : gt`Unable to update popped-out preview`,
        description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
      });
    }
  };

  if (!snapshot) return null;
  const pdfUrl =
    snapshot.navStatus._tag === "Success"
      ? previewPdfAssetUrl(snapshot.navStatus.url, httpBaseUrl)
      : null;
  const loadFailed = snapshot.navStatus._tag === "LoadFailed" ? snapshot.navStatus : null;
  const poppedOut = serverTab ? serverPictureInPicture : Boolean(desktopOverlay?.pictureInPicture);
  const canPopOut = serverTab
    ? poppedOut || (pdfUrl === null && supportsServerPictureInPicture())
    : true;

  return (
    <MiniPlayerShell
      threadRef={hostRef}
      miniPlayer={miniPlayer}
      sourceSize={sourceSize}
      label={gt`Floating browser preview`}
      recording={recording}
      headerHeight={PREVIEW_MINI_PLAYER_HEADER_HEIGHT}
      onOpenInPanel={foreign ? undefined : openInPanel}
      pillActions={
        canPopOut ? (
          <SharedTooltipTrigger
            render={
              <Button
                variant={poppedOut ? "secondary" : "ghost"}
                size="icon-xs"
                aria-label={
                  poppedOut ? gt`Close popped-out preview` : gt`Pop preview into separate window`
                }
                disabled={!serverTab && !desktopOverlay?.hasWebContents}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={toggleNativePictureInPicture}
              />
            }
            label={poppedOut ? gt`Close separate window` : gt`Pop into separate window`}
          >
            <PictureInPicture2 />
          </SharedTooltipTrigger>
        ) : null
      }
    >
      {(frame) =>
        serverTab ? (
          <div
            className="pointer-events-auto absolute inset-x-0 bottom-0 top-[36px] overflow-hidden rounded-b-xl"
            style={{ zIndex: PREVIEW_MINI_PLAYER_WEBVIEW_Z_INDEX }}
          >
            <ServerBrowserSurface
              ref={serverSurfaceRef}
              environmentId={threadRef.environmentId}
              threadId={threadRef.threadId}
              tabId={tabId}
              pdfUrl={pdfUrl}
              visible
              followSize={false}
              controlPosition="bottom"
              onViewport={(viewport) =>
                useStreamedSourceSize.setState(
                  (state) =>
                    state?.key === viewportKey &&
                    state.viewport.width === viewport.width &&
                    state.viewport.height === viewport.height
                      ? state
                      : { key: viewportKey, viewport },
                  true,
                )
              }
              onControlBarHeight={(height) => useControlBarHeight.setState(height, true)}
              onPopup={(popupTabId) =>
                foreign
                  ? whenPreviewTabKnown(threadRef, popupTabId, () =>
                      usePreviewMiniPlayerStore
                        .getState()
                        .open(hostRef, browserMiniPlayerSource(popupTabId, threadRef.threadId)),
                    )
                  : showPreviewPopup(threadRef, popupTabId, "floating")
              }
              className="size-full"
            />
          </div>
        ) : (
          <>
            <BrowserSurfaceSlot
              tabId={runtimeTabId}
              visible={Boolean(desktopOverlay?.hasWebContents) && !loadFailed}
              cornerRadius={PREVIEW_MINI_PLAYER_CORNER_RADIUS}
              zIndex={PREVIEW_MINI_PLAYER_WEBVIEW_Z_INDEX}
              fitSourceContent
              layoutVersion={`${frame.x}:${frame.y}`}
              className="absolute inset-x-0 bottom-0 top-[36px]"
            />
            {loadFailed ? (
              <div className="pointer-events-auto absolute inset-x-0 bottom-0 top-[36px] z-[48] overflow-hidden rounded-[inherit]">
                <PreviewUnreachable
                  url={loadFailed.url}
                  code={loadFailed.code}
                  description={loadFailed.description}
                  onReload={() => void previewBridge?.refresh(runtimeTabId)}
                />
              </div>
            ) : !desktopOverlay?.hasWebContents ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[36px] z-[49] flex items-center justify-center rounded-[inherit] bg-muted text-xs text-muted-foreground">
                <T>Reconnecting preview…</T>
              </div>
            ) : null}
          </>
        )
      }
    </MiniPlayerShell>
  );
}

function DeviceMiniPlayer({
  threadRef,
  source,
  miniPlayer,
}: Props & { readonly source: Extract<PreviewMiniPlayerSource, { kind: "device" }> }) {
  const gt = useGT();
  const { state: deviceState } = useDeviceState(threadRef.environmentId);
  const viewId = miniPlayerDeviceViewId(threadRef, source);
  const screen = useAtomValue(deviceStreamScreenAtom(viewId));
  const sourceSize = resolveDeviceMiniPlayerSourceSize(source.platform, screen);
  const device = deviceState.devices.find(
    (entry) => entry.hostId === source.hostId && entry.id === source.deviceId,
  );
  const host = deviceState.hosts.find((entry) => entry.id === source.hostId);
  const hostLabel = host?.label ?? gt`Device host`;
  const cornerRadius = (player: PreviewMiniPlayerSize) =>
    resolveDeviceMiniPlayerCornerRadius(source.platform, player);

  const openInPanel = () => {
    usePreviewMiniPlayerStore.getState().close(threadRef);
    useRightPanelStore.getState().openDevice(threadRef, {
      hostId: source.hostId,
      deviceId: source.deviceId,
      platform: source.platform,
      name: source.name,
    });
  };

  return (
    <MiniPlayerShell
      threadRef={threadRef}
      miniPlayer={miniPlayer}
      sourceSize={sourceSize}
      label={gt`Floating device preview`}
      onOpenInPanel={openInPanel}
      cornerRadius={cornerRadius}
    >
      {() => (
        <div
          className="pointer-events-auto absolute inset-0 overflow-hidden rounded-[inherit]"
          style={{ zIndex: PREVIEW_MINI_PLAYER_WEBVIEW_Z_INDEX }}
        >
          <DeviceStreamView
            environmentId={threadRef.environmentId}
            platform={source.platform}
            deviceId={source.deviceId}
            hostId={source.hostId}
            deviceName={device?.name ?? source.name}
            deviceDescription={`${hostLabel} · ${device?.version ?? source.platform}`}
            visible
            viewId={viewId}
            serveSimOnly={host?.kind === "simlock"}
          />
        </div>
      )}
    </MiniPlayerShell>
  );
}

/** Match native clipping and DOM radii to align their separately composited edges. */
function MiniPlayerShell({
  threadRef,
  miniPlayer,
  sourceSize,
  label,
  onOpenInPanel,
  pillActions,
  recording = false,
  headerHeight = 0,
  cornerRadius = frameCornerRadius,
  children,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly miniPlayer: PreviewMiniPlayerState;
  readonly sourceSize: PreviewMiniPlayerSourceSize;
  readonly label: string;
  /** Absent for another thread's browser, which the host's panel cannot hold. */
  readonly onOpenInPanel: (() => void) | undefined;
  readonly pillActions?: ReactNode;
  readonly recording?: boolean;
  readonly headerHeight?: number;
  /** The clip radius for a given frame; the pill stays inside the curve. */
  readonly cornerRadius?: (frame: PreviewMiniPlayerSize) => number;
  readonly children: (frame: PreviewMiniPlayerFrame) => ReactNode;
}) {
  const gt = useGT();
  const canvas = useChatCanvas();
  const gestureCleanupRef = useRef<(() => void) | null>(null);
  // Touch has no hover, so tapping the handle toggles the pill instead.
  const [pillOpen, setPillOpen] = useState(false);
  const handleRef = useRef<HTMLDivElement | null>(null);
  // The player's own window: a thread pop-out is another one.
  const view = useOwnerWindow();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- document pointerdown listener closes the open pill on an outside press
  useEffect(() => {
    if (!pillOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && handleRef.current?.contains(event.target)) return;
      setPillOpen(false);
    };
    view.document.addEventListener("pointerdown", dismiss, true);
    return () => view.document.removeEventListener("pointerdown", dismiss, true);
  }, [pillOpen, view]);
  const container = canvas?.container ?? null;
  const sourceKey = previewMiniPlayerSourceKey(miniPlayer.source);
  const heldSourceKey = streamedSourceKey(threadRef, sourceKey);
  const frame = canvas?.previewKey === sourceKey ? canvas.layout.frame : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels window pointer listeners when the gesture source changes
  useLayoutEffect(
    () => () => gestureCleanupRef.current?.(),
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Cancel gestures when their source or thread changes, as well as on unmount.
    [sourceKey, threadRef.environmentId, threadRef.threadId],
  );

  const latestFrame = useRef(frame);
  const latestSource = useRef(sourceSize);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the native pointer listener reads the latest frame when it releases the held source size
  useLayoutEffect(() => {
    latestFrame.current = frame;
    latestSource.current = sourceSize;
  }, [frame, sourceSize]);

  const radius = frame ? cornerRadius(frame) : PREVIEW_MINI_PLAYER_CORNER_RADIUS;
  const pillInset = Math.max(8, Math.round(radius * 0.55));

  const close = () => {
    usePreviewMiniPlayerStore.getState().close(threadRef);
  };

  const beginGesture = (
    event: ReactPointerEvent<HTMLElement>,
    direction: BrowserViewportResizeDirection | null,
  ) => {
    if (event.button !== 0 || !frame || !container || gestureCleanupRef.current) return;
    // Only toolbar background starts a drag; controls keep their own pointer behavior.
    if (
      event.target instanceof Element &&
      event.target.closest("button, input, textarea, select, a, [role='button'], [contenteditable]")
    )
      return;
    if (direction !== null) {
      useHeldSourceSize.setState({ key: heldSourceKey, source: sourceSize }, true);
    }
    const gesture = {
      pointerType: event.pointerType,
      pointerX: event.clientX,
      pointerY: event.clientY,
      frame,
      direction,
      source: sourceSize,
      moved: false,
    };
    event.preventDefault();
    event.stopPropagation();
    gestureCleanupRef.current = startPreviewMiniPlayerGesture({
      target: event.currentTarget,
      pointerId: event.pointerId,
      cursor: direction === null ? "grabbing" : getComputedStyle(event.currentTarget).cursor,
      finish: () => {
        gestureCleanupRef.current = null;
        if (direction === null) return;
        useHeldSourceSize.setState((state) => (state?.key === heldSourceKey ? null : state), true);
        const currentFrame = latestFrame.current;
        if (!currentFrame) return;
        const settled = settlePreviewMiniPlayerResize({
          frame: currentFrame,
          direction,
          held: gesture.source,
          headerHeight,
          source: latestSource.current,
          container,
        });
        if (settled)
          usePreviewMiniPlayerStore
            .getState()
            .resize(threadRef, sourceKey, settled.width, { x: settled.x, y: settled.y });
      },
      move: (event) => {
        const delta = { x: event.clientX - gesture.pointerX, y: event.clientY - gesture.pointerY };
        if (!gesture.moved && Math.hypot(delta.x, delta.y) < HANDLE_TAP_SLOP_PX) {
          // The header keeps its controls visible, so only the hover pill needs a tap.
          if (
            event.type === "pointerup" &&
            gesture.direction === null &&
            gesture.pointerType === "touch" &&
            !headerHeight
          ) {
            // Wait out the tap's click, which would otherwise land on the pill.
            setTimeout(() => setPillOpen((open) => !open), 0);
          }
          return;
        }
        gesture.moved = true;
        const store = usePreviewMiniPlayerStore.getState();
        if (gesture.direction === null) {
          store.move(
            threadRef,
            sourceKey,
            clampPreviewMiniPlayerPosition(
              { x: gesture.frame.x + delta.x, y: gesture.frame.y + delta.y },
              container,
              gesture.frame,
            ),
          );
          return;
        }
        const next = resizePreviewMiniPlayer({
          start: gesture.frame,
          direction: gesture.direction,
          delta,
          source: sourceSize,
          container,
          headerHeight,
        });
        store.resize(threadRef, sourceKey, next.width, { x: next.x, y: next.y });
      },
    });
  };

  return (
    <div className="pointer-events-none absolute inset-0">
      {frame ? (
        <section
          aria-label={label}
          data-preview-mini-player={sourceKey}
          className="pointer-events-none absolute select-none"
          style={{
            left: frame.x,
            top: frame.y,
            width: frame.width,
            height: frame.height,
            borderRadius: radius,
          }}
        >
          <div
            ref={handleRef}
            data-pill-open={pillOpen ? "" : undefined}
            className={cn(
              "group pointer-events-auto absolute z-[49] touch-none cursor-grab active:cursor-grabbing",
              headerHeight
                ? "inset-x-0 top-0 h-[36px] rounded-t-xl border-b border-border/80 bg-popover"
                : "size-3 pointer-coarse:-m-2.5 pointer-coarse:size-8",
            )}
            style={headerHeight ? undefined : { right: pillInset, top: pillInset }}
            data-preview-mini-player-drag
            onPointerDown={(event) => beginGesture(event, null)}
          >
            <div
              role={recording && !headerHeight ? "status" : undefined}
              aria-label={recording && !headerHeight ? gt`Recording preview` : undefined}
              aria-hidden={!recording}
              className={cn(
                "absolute right-0 top-0 size-2 transition-opacity group-hover:opacity-0 group-focus-within:opacity-0 group-data-pill-open:opacity-0 pointer-coarse:right-2.5 pointer-coarse:top-2.5",
                headerHeight && "hidden",
              )}
            >
              <span
                className={cn(
                  "block size-2 rounded-full shadow-sm ring-1 ring-background/70",
                  recording
                    ? "bg-destructive motion-safe:animate-status-pulse"
                    : "bg-foreground/25",
                )}
              />
            </div>
            <div
              className={cn(
                "absolute flex items-center gap-0.5 p-0.5",
                headerHeight
                  ? "inset-0"
                  : "pointer-events-none right-0 top-0 h-8 cursor-grab rounded-lg border border-border/80 bg-popover/92 opacity-0 shadow-lg/20 backdrop-blur-xl transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-data-pill-open:pointer-events-auto group-data-pill-open:opacity-100 active:cursor-grabbing pointer-coarse:right-2.5 pointer-coarse:top-2.5",
              )}
            >
              {headerHeight ? (
                <span className="flex min-w-0 flex-1 items-center gap-1.5 px-2 text-xs text-muted-foreground">
                  <GripHorizontal className="size-4 shrink-0" />
                  <span className="truncate">
                    <T>Drag to move</T>
                  </span>
                </span>
              ) : null}
              {recording ? (
                <span
                  role={headerHeight ? "status" : undefined}
                  aria-label={headerHeight ? gt`Recording preview` : undefined}
                  aria-hidden={!headerHeight}
                  className="flex size-6 shrink-0 items-center justify-center"
                >
                  <span className="size-2 rounded-full bg-destructive motion-safe:animate-status-pulse" />
                </span>
              ) : null}
              {onOpenInPanel ? (
                <SharedTooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={gt`Open preview in right panel`}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={onOpenInPanel}
                    />
                  }
                  label={
                    <>
                      <T>Open in right panel</T>
                    </>
                  }
                >
                  <PanelRightIcon />
                </SharedTooltipTrigger>
              ) : null}
              {pillActions}
              <SharedTooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={gt`Close floating preview`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={close}
                  />
                }
                label={
                  <>
                    <T>Close floating preview</T>
                  </>
                }
              >
                <XIcon />
              </SharedTooltipTrigger>
            </div>
          </div>

          <div className="absolute inset-0 z-[47] rounded-[inherit] bg-muted shadow-2xl/35" />
          {children(frame)}
          <div className="pointer-events-none absolute inset-0 z-[49] rounded-[inherit] ring-1 ring-inset ring-border/80" />
          {RESIZE_HANDLES.map(({ direction, className }) => (
            <div
              key={direction}
              role="presentation"
              data-preview-mini-player-resize={direction}
              className={cn("pointer-events-auto absolute z-[49] touch-none", className)}
              onPointerDown={(event) => beginGesture(event, direction)}
            />
          ))}
        </section>
      ) : null}
    </div>
  );
}
