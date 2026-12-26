import { msg } from "gt-react";
import { m as resolveCopy } from "../../i18n/messages";
import { useAtomValue } from "@effect/atom-react";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  type UsageSourceKind,
  usageSourceKindLabel,
  usageSourceName,
} from "@t3tools/client-runtime/usage-sources";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { T, useGT, useMessages, Var } from "gt-react";
import { LinkIcon, NetworkIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { useServerConfigs } from "../../state/entities";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { UsageLimitSourceDialog, type UsageSourceTarget } from "./AddUsageLimitSourceDialog";
import {
  RemoveSettingsItemDialog,
  SettingsItemRow,
  useSaveEnvironmentSettings,
} from "./SettingsItemRow";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const KIND_ICONS = { cliproxy: NetworkIcon, http: LinkIcon };

/** Rows that list, add, edit, and remove the places one environment reads usage limits from. */
export function UsageProviderSettings({
  environmentId,
  environmentLabel,
  sources,
  cursorKeychainUsageEnabled,
  usageResetRemindersEnabled,
  usageResetReminderNtfyUrl,
  readOnly,
}: {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly sources: UnifiedSettings["usageLimitSources"];
  readonly cursorKeychainUsageEnabled: boolean;
  readonly usageResetRemindersEnabled: boolean;
  readonly usageResetReminderNtfyUrl: string;
  readonly readOnly: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const updateCursorSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "update Cursor account usage",
  });
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const platform = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.environment
    .platform;
  const canUpdateReminders = useAtomValue(
    serverEnvironment.updateSettings.permissionAtom(environmentId),
  );
  const [ntfyDraft, setNtfyDraft] = useState<string | null>(null);
  const [updatingReminders, setUpdatingReminders] = useState(false);
  const updateReminderSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "update usage reset reminders",
  });
  const [updatingCursor, setUpdatingCursor] = useState(false);
  const saveSettings = useSaveEnvironmentSettings(environmentId);
  const readings = useServerConfigs().get(environmentId)?.usageLimitSources;
  const [editing, setEditing] = useState<UsageSourceTarget | null>(null);
  const [removing, setRemoving] = useState<{
    readonly id: UsageLimitSourceId;
    readonly name: string;
  } | null>(null);
  const kinds: ReadonlyArray<{ readonly kind: UsageSourceKind; readonly description: string }> = [
    { kind: "cliproxy", description: gt`Limits of every account a hub pools` },
    { kind: "http", description: gt`Limits your own endpoint reports as JSON` },
  ];

  const setCursorUsageEnabled = async (enabled: boolean) => {
    setUpdatingCursor(true);
    const result = await updateCursorSettings({
      environmentId,
      input: { patch: { cursorKeychainUsageEnabled: enabled } },
    });
    if (result._tag === "Success") {
      await refreshProviders({ environmentId, input: {} });
    }
    setUpdatingCursor(false);
  };

  return (
    <>
      <SettingsSection
        {...searchableSetting("usage-providers")}
        description={gt`Other places to read subscription limits from. They show in Usage → Limits.`}
        headerAction={
          !readOnly ? (
            <Menu>
              <MenuTrigger render={<Button size="xs" variant="outline" />}>
                <PlusIcon className="size-3" aria-hidden />
                <T>Add source</T>
              </MenuTrigger>
              <MenuPopup align="end">
                {kinds.map(({ kind, description }) => {
                  const Icon = KIND_ICONS[kind];
                  return (
                    <MenuItem key={kind} onClick={() => setEditing({ kind, saved: null })}>
                      <Icon aria-hidden />
                      <span className="grid py-0.5">
                        <span>{usageSourceKindLabel(kind, m)}</span>
                        <span className="text-xs text-muted-foreground">{description}</span>
                      </span>
                    </MenuItem>
                  );
                })}
              </MenuPopup>
            </Menu>
          ) : null
        }
      >
        <SettingsRow
          title={resolveCopy(msg("Usage reset reminders"))}
          description={resolveCopy(
            msg(
              "Get a notification in the final hour before a Claude or Codex subscription window resets, showing usage and remaining allowance. Use your ntfy topic below, or T3 Connect with Device Notifications.",
            ),
          )}
          control={
            <Switch
              aria-label={resolveCopy(msg("Usage reset reminders"))}
              checked={usageResetRemindersEnabled}
              disabled={readOnly || !canUpdateReminders || updatingReminders}
              onCheckedChange={(enabled) => {
                setUpdatingReminders(true);
                void updateReminderSettings({
                  environmentId,
                  input: { patch: { usageResetRemindersEnabled: enabled } },
                }).finally(() => setUpdatingReminders(false));
              }}
            />
          }
        />
        <SettingsRow
          title={resolveCopy(msg("ntfy topic URL"))}
          description={resolveCopy(
            msg(
              "Subscribe to this topic in the ntfy app. Leave empty to use T3 Connect. Use an unguessable topic name on public servers.",
            ),
          )}
          control={
            <div className="flex w-72 items-center gap-2">
              <Input
                aria-label={resolveCopy(msg("ntfy topic URL"))}
                type="url"
                placeholder="https://ntfy.sh/your-topic"
                value={ntfyDraft ?? usageResetReminderNtfyUrl}
                disabled={readOnly || !canUpdateReminders || updatingReminders}
                onChange={(event) => setNtfyDraft(event.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={
                  ntfyDraft === null || readOnly || !canUpdateReminders || updatingReminders
                }
                onClick={() => {
                  setUpdatingReminders(true);
                  void updateReminderSettings({
                    environmentId,
                    input: {
                      patch: {
                        usageResetReminderNtfyUrl: (ntfyDraft ?? usageResetReminderNtfyUrl).trim(),
                      },
                    },
                  }).finally(() => setUpdatingReminders(false));
                }}
              >
                <T>Save</T>
              </Button>
            </div>
          }
        />
        {platform?.os === "darwin" ? (
          <SettingsRow
            id="cursor-keychain-usage"
            title={resolveCopy(msg("Cursor account usage"))}
            description={resolveCopy(
              msg(
                "Read your existing Cursor CLI login from macOS Keychain to show account history and monthly limits. macOS may ask you to allow access.",
              ),
            )}
            control={
              <Switch
                aria-label={resolveCopy(msg("Cursor account usage"))}
                checked={cursorKeychainUsageEnabled}
                disabled={readOnly || updatingCursor}
                onCheckedChange={(enabled) => void setCursorUsageEnabled(enabled)}
              />
            }
          />
        ) : null}
        {Object.keys(sources).length === 0 ? (
          <SettingsRow title={gt`No usage sources yet`} />
        ) : null}
        {Object.entries(sources).map(([key, source]) => {
          const id = UsageLimitSourceId.make(key);
          const name = usageSourceName(source);
          const Icon = KIND_ICONS[source.kind];
          return (
            <SettingsItemRow
              key={id}
              environmentId={environmentId}
              settingPath={`usageLimitSources.${id}`}
              icon={<Icon aria-hidden />}
              name={name}
              detail={
                <>
                  {usageSourceKindLabel(source.kind, m)} · <bdi dir="ltr">{source.url}</bdi>
                </>
              }
              problem={
                source.enabled ? readings?.find((reading) => reading.id === id)?.error : undefined
              }
              enabled={source.enabled}
              readOnly={readOnly}
              onEnabledChange={(enabled) =>
                updateSettings({ usageLimitSources: { [id]: { ...source, enabled } } })
              }
              onEdit={() => setEditing({ kind: source.kind, saved: { id, source } })}
              onRemove={() => setRemoving({ id, name })}
            />
          );
        })}
      </SettingsSection>
      {editing !== null && !readOnly ? (
        <UsageLimitSourceDialog
          target={editing}
          environmentId={environmentId}
          environmentLabel={environmentLabel}
          sources={sources}
          // A save that finishes after another dialog opened leaves that one open.
          onClose={() => setEditing((current) => (current === editing ? null : current))}
        />
      ) : null}
      {removing !== null && !readOnly ? (
        <RemoveSettingsItemDialog
          name={removing.name}
          description={
            <T>
              Its limits no longer show in Usage. Any key stored on <Var>{environmentLabel}</Var> is
              deleted.
            </T>
          }
          onRemove={() => saveSettings({ usageLimitSources: { [removing.id]: null } })}
          onClose={() => setRemoving((current) => (current === removing ? null : current))}
        />
      ) : null}
    </>
  );
}
