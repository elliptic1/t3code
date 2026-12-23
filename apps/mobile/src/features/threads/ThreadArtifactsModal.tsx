import { msg, T, useMessages } from "gt-react-native";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { m as resolveCopy } from "../../i18n/messages";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { THREAD_ARTIFACT_MAX_BYTES, type ThreadArtifact } from "@t3tools/contracts/threadArtifact";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import * as Option from "effect/Option";
import { useEffect, useRef, useState } from "react";
import { Alert, Modal, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import {
  downloadAndShareAttachment,
  isApkFile,
  openAttachmentInViewer,
  startApkInstall,
} from "../../lib/attachmentDownload";
import { beginForegroundHandoff } from "../../lib/foreground-handoff";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { usePreparedConnection } from "../../state/session";

export function ThreadArtifactsModal(props: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  onClose: () => void;
}) {
  return (
    <Modal visible animationType="slide" onRequestClose={props.onClose}>
      <ArtifactFiles {...props} />
    </Modal>
  );
}

function ArtifactFiles(props: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const messages = useMessages();
  const locale = useFormattingLocale();
  const connection = usePreparedConnection(props.environmentId);
  const [scope, setScope] = useState<"thread" | "all">("thread");
  const query = useEnvironmentQuery(
    serverEnvironment.artifactsLive({
      environmentId: props.environmentId,
      input: scope === "all" ? {} : { threadId: props.threadId },
    }),
  );
  const canUpload = useAtomValue(
    serverEnvironment.createArtifactUploadUrl.permissionAtom(props.environmentId),
  );
  const canRename = useAtomValue(
    serverEnvironment.renameArtifact.permissionAtom(props.environmentId),
  );
  const canDelete = useAtomValue(
    serverEnvironment.deleteArtifact.permissionAtom(props.environmentId),
  );
  const canDownload = useAtomValue(
    serverEnvironment.createArtifactDownloadUrl.permissionAtom(props.environmentId),
  );
  const uploadUrl = useAtomCommand(serverEnvironment.createArtifactUploadUrl);
  const downloadUrl = useAtomCommand(serverEnvironment.createArtifactDownloadUrl);
  const rename = useAtomCommand(serverEnvironment.renameArtifact);
  const remove = useAtomCommand(serverEnvironment.deleteArtifact);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<ThreadArtifact | null>(null);
  const [name, setName] = useState("");
  const transfer = useRef<AbortController | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- aborts the native file transfer when the modal closes
  useEffect(() => () => transfer.current?.abort(), []);

  function absoluteUrl(relativeUrl: string) {
    if (Option.isNone(connection)) throw new Error("Reconnect to the server to transfer files.");
    return new URL(relativeUrl, connection.value.httpBaseUrl).href;
  }
  async function perform(action: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    const controller = new AbortController();
    transfer.current = controller;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      transfer.current = null;
      setBusy(false);
      setStatus(null);
    }
  }
  async function upload(previous?: ThreadArtifact) {
    await perform(async (signal) => {
      const { getDocumentAsync } = await import("expo-document-picker");
      const endHandoff = beginForegroundHandoff();
      const picked = await getDocumentAsync({
        multiple: false,
        copyToCacheDirectory: true,
      }).finally(endHandoff);
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      const { File, UploadType } = await import("expo-file-system");
      const file = new File(asset.uri);
      try {
        if (signal.aborted) return;
        const sizeBytes = asset.size ?? file.size;
        if (sizeBytes > THREAD_ARTIFACT_MAX_BYTES) throw new Error("Artifacts can be up to 2 GB.");
        const mimeType =
          asset.mimeType ||
          (asset.name.toLowerCase().endsWith(".apk")
            ? "application/vnd.android.package-archive"
            : "application/octet-stream");
        setStatus(resolveCopy(msg("Preparing upload…")));
        const result = await uploadUrl({
          environmentId: props.environmentId,
          input: {
            threadId: previous?.threadId ?? props.threadId,
            name: previous?.name ?? asset.name,
            mimeType,
            sizeBytes,
            ...(previous
              ? { replace: { id: previous.id, expectedRevision: previous.revision } }
              : {}),
          },
        });
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
        if (signal.aborted) return;
        const response = await file.upload(absoluteUrl(result.value.relativeUrl), {
          httpMethod: "POST",
          uploadType: UploadType.BINARY_CONTENT,
          signal,
          headers: { "Content-Type": mimeType },
          onProgress: ({ bytesSent, totalBytes }) =>
            setStatus(
              resolveCopy(
                msg`Uploading… ${{ value1: totalBytes > 0 ? Math.floor((bytesSent / totalBytes) * 100) : 0 }}%`,
              ),
            ),
        });
        if (response.status < 200 || response.status >= 300)
          throw new Error(response.body || "Could not upload the artifact.");
      } finally {
        // The picker returned a disposable cache copy, never the user's original file.
        if (file.exists) file.delete();
      }
    });
  }
  async function download(artifact: ThreadArtifact, action: "open" | "install" | "share") {
    await perform(async (signal) => {
      setStatus(resolveCopy(msg("Downloading…")));
      const result = await downloadUrl({
        environmentId: props.environmentId,
        input: { threadId: artifact.threadId, id: artifact.id },
      });
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
      const url = absoluteUrl(result.value.relativeUrl);
      if (action === "install") {
        const { notifies } = await startApkInstall({ url, attachment: artifact });
        setNotice(
          resolveCopy(
            notifies
              ? msg(
                  "Installing in the background. You can leave the app; a notification shows progress.",
                )
              : msg(
                  "Installing in the background. You can leave the app, but come back to confirm the install. Turn on notifications to see progress.",
                ),
          ),
        );
      } else if (action === "open")
        await openAttachmentInViewer({ uri: url, attachment: artifact, signal });
      else await downloadAndShareAttachment({ url, attachment: artifact, signal });
    });
  }
  function confirmDelete(artifact: ThreadArtifact) {
    Alert.alert(
      resolveCopy(msg("Delete artifact?")),
      resolveCopy(msg`Remove ${{ name: artifact.name }} from the server?`),
      [
        { text: resolveCopy(msg("Keep file")), style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            void perform(async () => {
              const result = await remove({
                environmentId: props.environmentId,
                input: {
                  threadId: artifact.threadId,
                  id: artifact.id,
                  expectedRevision: artifact.revision,
                },
              });
              if (result._tag === "Failure") throw squashAtomCommandFailure(result);
            }),
        },
      ],
    );
  }
  return (
    <View
      className="flex-1 bg-screen"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <View className="flex-row items-center justify-between border-b border-border px-4 py-2">
        <Text className="text-lg font-semibold text-foreground">
          <T>Artifacts</T>
        </Text>
        <Button label={resolveCopy(msg("Done"))} tone="text" onPress={props.onClose} />
      </View>
      <ScrollView contentContainerClassName="gap-4 p-4" keyboardShouldPersistTaps="handled">
        <SegmentedControl
          options={[
            { value: "thread", label: resolveCopy(msg("This thread")) },
            { value: "all", label: resolveCopy(msg("All threads")) },
          ]}
          selected={scope}
          onSelect={setScope}
          role="tab"
        />
        <Text className="text-sm text-foreground-muted">
          {scope === "all" ? (
            resolveCopy(
              msg("Files saved with every thread, newest first. New files go to this thread."),
            )
          ) : (
            <T>Files saved with this thread, available on every connected client.</T>
          )}
        </Text>
        <Button
          label={resolveCopy(msg("Add file"))}
          disabled={busy || !canUpload}
          onPress={() => void upload()}
        />
        {busy ? (
          <View className="gap-2">
            <Text accessibilityRole="text" className="text-sm text-foreground-muted">
              {status ?? resolveCopy(msg("Working…"))}
            </Text>
            <Button
              label={resolveCopy(msg("Cancel transfer"))}
              tone="text"
              onPress={() => transfer.current?.abort()}
            />
          </View>
        ) : null}
        {notice ? <Text className="text-sm text-foreground-muted">{notice}</Text> : null}
        {error || query.error ? (
          <Text accessibilityRole="alert" className="text-sm text-destructive">
            {error ?? query.error}
          </Text>
        ) : null}
        {!query.data && query.isPending ? (
          <Text className="text-sm text-foreground-muted">
            <T>Loading artifacts…</T>
          </Text>
        ) : null}
        {query.data?.artifacts.length === 0 ? (
          <Text className="text-sm text-foreground-muted">
            <T>No artifacts yet. Add a file or ask the agent to publish one.</T>
          </Text>
        ) : null}
        {query.data?.artifacts.map((artifact) => (
          <View key={artifact.id} className="gap-2 rounded-xl border border-border p-3">
            <Text className="text-base font-semibold text-foreground">{artifact.name}</Text>
            {scope === "all" ? (
              <Text className="text-xs text-foreground-muted">
                {artifact.threadId === props.threadId
                  ? resolveCopy(msg("This thread"))
                  : (artifact.threadTitle ?? resolveCopy(msg("Another thread")))}
              </Text>
            ) : null}
            <Text className="text-xs text-foreground-muted">
              {formatAttachmentSize(artifact.sizeBytes, messages, locale)}
            </Text>
            {editing?.id === artifact.id ? (
              <View className="gap-2">
                <TextInput
                  accessibilityLabel={resolveCopy(msg("Artifact name"))}
                  className="rounded-lg border border-border px-3 py-2 text-foreground"
                  value={name}
                  onChangeText={setName}
                  maxLength={255}
                  autoFocus
                />
                <View className="flex-row flex-wrap gap-2">
                  <Button
                    label={resolveCopy(msg("Save name"))}
                    disabled={busy || !canRename || !name.trim()}
                    onPress={() =>
                      void perform(async () => {
                        const result = await rename({
                          environmentId: props.environmentId,
                          input: {
                            threadId: artifact.threadId,
                            id: artifact.id,
                            expectedRevision: editing?.revision ?? artifact.revision,
                            name: name.trim(),
                          },
                        });
                        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
                        setEditing(null);
                      })
                    }
                  />
                  <Button
                    label={resolveCopy(msg("Cancel"))}
                    tone="text"
                    onPress={() => setEditing(null)}
                  />
                </View>
              </View>
            ) : (
              <>
                <View className="flex-row flex-wrap gap-2">
                  <Button
                    label={
                      isApkFile(artifact)
                        ? resolveCopy(msg("Install and open"))
                        : resolveCopy(msg("Open"))
                    }
                    disabled={busy || !canDownload}
                    onPress={() =>
                      void download(artifact, isApkFile(artifact) ? "install" : "open")
                    }
                  />
                  <Button
                    label={resolveCopy(msg("Save or share"))}
                    disabled={busy || !canDownload}
                    onPress={() => void download(artifact, "share")}
                  />
                </View>
                <View className="flex-row flex-wrap gap-2">
                  <Button
                    label={resolveCopy(msg("Rename"))}
                    tone="text"
                    disabled={busy || !canRename}
                    onPress={() => {
                      setEditing(artifact);
                      setName(artifact.name);
                    }}
                  />
                  <Button
                    label={resolveCopy(msg("Replace"))}
                    tone="text"
                    disabled={busy || !canUpload}
                    onPress={() => void upload(artifact)}
                  />
                  <Button
                    label="Delete"
                    tone="text"
                    disabled={busy || !canDelete}
                    onPress={() => confirmDelete(artifact)}
                  />
                </View>
              </>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
