import {
  CommandId,
  MessageId,
  ProjectId,
  ThreadId,
  type EnvironmentId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ServerSettings } from "@t3tools/contracts/settings";
import type { VoiceAction } from "@t3tools/client-runtime/voice-conversation";
import {
  createEnvironmentRpcCommand,
  runAtomCommand,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadRuntimeCanArchive } from "@t3tools/client-runtime/state/models";
import { readCustomModelEntries } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { EnvironmentProject, EnvironmentThreadShell } from "../state/shell.ts";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { createServerEnvironmentAtoms } from "../state/server.ts";
import type { createProjectEnvironmentAtoms } from "../state/projects.ts";
import type { createThreadEnvironmentAtoms } from "../state/threads.ts";

export function voiceResult<A, E>(result: AtomCommandResult<A, E>): A {
  if (AsyncResult.isSuccess(result)) return result.value;
  if (AsyncResult.isFailure(result)) {
    const failure = squashAtomCommandFailure(result);
    throw failure instanceof Error ? failure : new Error(String(failure));
  }
  throw new Error("Application action did not finish.");
}
export function createVoiceActionBindings<R, ER>(deps: {
  connectionAtomRuntime: Parameters<
    typeof createEnvironmentRpcCommand<R, ER, typeof WS_METHODS.serverCreateVoiceSession>
  >[0];
  appAtomRegistry: AtomRegistry.AtomRegistry;
  serverEnvironment: ReturnType<typeof createServerEnvironmentAtoms>;
  projectEnvironment: ReturnType<typeof createProjectEnvironmentAtoms>;
  threadEnvironment: ReturnType<typeof createThreadEnvironmentAtoms>;
  randomUUID: () => string;
  readProjects: () => readonly EnvironmentProject[];
  readThreadShells: () => readonly EnvironmentThreadShell[];
  readThreadShell: (ref: ScopedThreadRef) => EnvironmentThreadShell | null;
  waitForProject: (ref: ScopedProjectRef) => Promise<EnvironmentProject | null>;
  waitForThreadShell: (ref: ScopedThreadRef) => Promise<boolean>;
}) {
  const {
    connectionAtomRuntime,
    appAtomRegistry,
    serverEnvironment,
    projectEnvironment,
    threadEnvironment,
    randomUUID,
    readProjects,
    readThreadShells,
    readThreadShell,
    waitForProject,
    waitForThreadShell,
  } = deps;
  const syncVoiceHistoryCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "voice:sync-history",
    tag: WS_METHODS.serverSyncVoiceHistory,
  });
  const createVoiceSessionCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "voice:create-session",
    tag: WS_METHODS.serverCreateVoiceSession,
  });
  const launchThread = createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "voice:launch-thread",
    tag: ORCHESTRATION_V2_WS_METHODS.launchThread,
  });
  const readProjection = createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "voice:read-thread",
    tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  });
  const readArchived = createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "voice:archived-threads",
    tag: ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot,
  });
  function createVoiceActions(
    environmentId: EnvironmentId,
    openThread: (threadId: ThreadId) => Promise<void>,
    focusedThread: () => string | null = () => null,
  ) {
    const createdThreads = new Map<ThreadId, Parameters<typeof readThreadShell>[0]>();
    const readSettings = () => {
      const settings = appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId));
      if (!settings) throw new Error("Environment settings are not loaded.");
      return settings;
    };
    const modelCatalog = () => {
      const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
      if (!config) throw new Error("Environment model catalog is not loaded.");
      const settings = readSettings();
      return config.providers
        .filter(
          (provider) =>
            provider.enabled && provider.installed && provider.availability !== "unavailable",
        )
        .map((provider) => {
          const customConfig = settings.providerInstances[provider.instanceId]?.config;
          const custom = readCustomModelEntries(
            customConfig && typeof customConfig === "object" && "customModels" in customConfig
              ? customConfig.customModels
              : undefined,
          );
          return {
            instanceId: provider.instanceId,
            name: provider.displayName ?? provider.driver,
            models: [
              ...provider.models,
              ...custom.filter(
                (model) => !provider.models.some((entry) => entry.slug === model.slug),
              ),
            ].map((model) => ({ model: model.slug, name: model.name })),
          };
        });
    };
    const validateSelection = (selection: ModelSelection) => {
      if (
        !modelCatalog().some(
          (provider) =>
            provider.instanceId === selection.instanceId &&
            provider.models.some((model) => model.model === selection.model),
        )
      )
        throw new Error(
          "Model is not available in this environment. Use list_models to choose a model.",
        );
    };
    const projectModel = (project: EnvironmentProject, settings: ServerSettings) => {
      const resolved = resolveProjectSettings(settings, project.id, project);
      const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
      const provider = config?.providers.find(
        (entry) =>
          entry.enabled &&
          entry.installed &&
          entry.availability !== "unavailable" &&
          entry.models.length > 0,
      );
      const model = provider?.models.find((entry) => entry.isDefault) ?? provider?.models[0];
      return {
        projectId: project.id,
        modelOverride: resolved.overrides.defaultModelSelection ?? null,
        defaultModelSelection:
          resolved.settings.defaultModelSelection ??
          (provider && model ? { instanceId: provider.instanceId, model: model.slug } : null),
        source: resolved.settings.defaultModelSelection
          ? resolved.sources.defaultModelSelection
          : "provider_fallback",
      };
    };

    return async (action: VoiceAction): Promise<unknown> => {
      const projects = readProjects().filter((project) => project.environmentId === environmentId);
      switch (action.action) {
        case "get_voice_settings": {
          const settings = appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId));
          if (!settings) throw new Error("Environment settings are not loaded.");
          return { instructions: settings.voiceInstructions };
        }
        case "update_voice_settings": {
          const settings = voiceResult(
            await runAtomCommand(appAtomRegistry, serverEnvironment.updateSettings, {
              environmentId,
              input: { patch: { voiceInstructions: action.instructions } },
            }),
          );
          return { instructions: settings.voiceInstructions };
        }
        case "get_context": {
          const threadId = focusedThread();
          // A route can outlive its thread after archival or deletion. Resolve it
          // against the current shell on every call rather than trusting the route ID.
          const thread = threadId
            ? readThreadShell(scopeThreadRef(environmentId, ThreadId.make(threadId)))
            : null;
          return {
            environmentId,
            currentThreadId:
              thread && thread.archivedAt === null && thread.deletedAt === null ? thread.id : null,
          };
        }
        case "list_projects":
          return projects.map((project) => ({
            id: project.id,
            title: project.title,
            workspaceRoot: project.workspaceRoot,
            ...projectModel(project, readSettings()),
          }));
        case "list_models":
          return modelCatalog();
        case "get_usage_limits": {
          // A failed refresh still leaves the last good limits; checkedAt says how old they are.
          await runAtomCommand(appAtomRegistry, serverEnvironment.refreshProviders, {
            environmentId,
            input: { limitsOnly: true },
          });
          const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
          if (!config) throw new Error("Environment providers are not loaded.");
          return config.providers
            .filter((provider) => provider.enabled && provider.usageLimits)
            .map(({ instanceId, displayName, driver, usageLimits: limits }) => ({
              instanceId,
              name: displayName ?? driver,
              checkedAt: limits?.checkedAt,
              unavailable: limits?.unavailable,
              needsUsageAccess: limits?.needsUsageAccess,
              zeroSpendCap: limits?.zeroSpendCap,
              windows: limits?.windows.map((window) => ({
                label: window.label,
                kind: window.kind,
                usedPercent: Math.round(window.usedPercent),
                remainingPercent: Math.round(100 - window.usedPercent),
                resetsAt: window.resetsAt,
                modelIds: window.modelIds,
              })),
            }));
        }
        case "get_project_model":
        case "set_project_model": {
          const project = projects.find((entry) => entry.id === action.projectId);
          if (!project)
            throw new Error("Project not found in this environment. List projects first.");
          const settings = readSettings();
          if (action.action === "get_project_model") return projectModel(project, settings);
          const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
          if (!config?.environment?.capabilities.projectSettingsOverrides)
            throw new Error(
              "This environment does not support project settings overrides. Update its server first.",
            );
          if (action.modelSelection !== null) validateSelection(action.modelSelection);
          const overrides = { ...resolveProjectSettings(settings, project.id, project).overrides };
          if (action.modelSelection === null) delete overrides.defaultModelSelection;
          else overrides.defaultModelSelection = action.modelSelection;
          const saved = voiceResult(
            await runAtomCommand(appAtomRegistry, serverEnvironment.updateSettings, {
              environmentId,
              input: { patch: { projectSettingsOverrides: { [project.id]: overrides } } },
            }),
          );
          return projectModel(project, saved);
        }
        case "list_threads": {
          const threads = readThreadShells().filter(
            (thread) =>
              thread.environmentId === environmentId &&
              (!action.projectId || thread.projectId === action.projectId) &&
              (!action.query || thread.title.toLowerCase().includes(action.query.toLowerCase())),
          );
          const archived = voiceResult(
            await runAtomCommand(appAtomRegistry, readArchived, { environmentId, input: {} }),
          );
          return {
            totalActiveMatches: threads.length,
            archived: archived.threads
              .filter(
                (thread) =>
                  (!action.projectId || thread.projectId === action.projectId) &&
                  (!action.query ||
                    thread.title.toLowerCase().includes(action.query.toLowerCase())),
              )
              .slice(0, 100)
              .map((thread) => ({
                id: thread.id,
                projectId: thread.projectId,
                title: thread.title,
                modelSelection: thread.modelSelection,
              })),
            active: threads.slice(0, 100).map((thread) => ({
              id: thread.id,
              projectId: thread.projectId,
              title: thread.title,
              modelSelection: thread.modelSelection,
              status: thread.runtime?.status ?? "idle",
              error: thread.runtime?.lastError,
              settled: thread.settledOverride,
              archived: thread.archivedAt !== null,
              needsApproval: thread.hasPendingApprovals,
              needsInput: thread.hasPendingUserInput,
            })),
          };
        }
        case "create_project": {
          const result = voiceResult(
            await runAtomCommand(appAtomRegistry, projectEnvironment.createNew, {
              environmentId,
              input: { name: action.name },
            }),
          );
          await waitForProject(scopeProjectRef(environmentId, result.projectId));
          return result;
        }
        case "add_project": {
          const projectId = ProjectId.make(randomUUID());
          voiceResult(
            await runAtomCommand(appAtomRegistry, projectEnvironment.create, {
              environmentId,
              input: {
                projectId,
                title: action.name,
                workspaceRoot: action.path,
                createWorkspaceRootIfMissing: false,
              },
            }),
          );
          await waitForProject(scopeProjectRef(environmentId, projectId));
          return { projectId };
        }
        case "create_thread": {
          const project = projects.find((candidate) => candidate.id === action.projectId);
          if (!project)
            throw new Error("Project not found in this environment. List projects first.");
          const settings = appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId));
          if (!settings) throw new Error("Environment settings are not loaded.");
          const effective = resolveProjectSettings(settings, project.id, project).settings;
          if (action.modelSelection) validateSelection(action.modelSelection);
          const modelSelection =
            action.modelSelection ?? projectModel(project, settings).defaultModelSelection;
          if (!modelSelection)
            throw new Error(
              "Configure a default coding model in Settings before creating a voice thread.",
            );
          const threadId = ThreadId.make(randomUUID());
          voiceResult(
            await runAtomCommand(appAtomRegistry, launchThread, {
              environmentId,
              input: {
                commandId: CommandId.make(randomUUID()),
                threadId,
                projectId: project.id,
                title: action.title,
                modelSelection,
                runtimeMode: effective.defaultRuntimeMode,
                interactionMode: "default",
                ...(action.message === undefined
                  ? {}
                  : {
                      initialMessage: {
                        messageId: MessageId.make(randomUUID()),
                        text: action.message,
                        attachments: [],
                      },
                    }),
                workspaceStrategy:
                  effective.defaultThreadEnvMode === "worktree"
                    ? { type: "worktree", baseRef: "HEAD", startFromOrigin: false }
                    : { type: "root" },
              },
            }),
          );
          const ref = scopeThreadRef(environmentId, threadId);
          createdThreads.set(threadId, ref);
          if (!(await waitForThreadShell(ref)))
            throw new Error(
              `Thread ${threadId} was created but has not appeared in the UI yet. Do not create it again.`,
            );
          await openThread(threadId);
          return {
            threadId,
            modelSelection: readThreadShell(ref)?.modelSelection ?? modelSelection,
          };
        }
      }
      const threadId = ThreadId.make(action.threadId);
      const ref = scopeThreadRef(environmentId, threadId);
      let thread = readThreadShell(ref);
      if (!thread && action.action === "unarchive_thread") {
        const archived = voiceResult(
          await runAtomCommand(appAtomRegistry, readArchived, { environmentId, input: {} }),
        );
        if (!archived.threads.some((entry) => entry.id === threadId))
          throw new Error("Archived thread not found.");
      } else if (!thread) {
        if (createdThreads.has(threadId)) {
          await waitForThreadShell(ref);
          thread = readThreadShell(ref);
        }
        if (!thread) throw new Error("Thread not found in this environment. List threads first.");
      }
      switch (action.action) {
        case "set_thread_model": {
          validateSelection(action.modelSelection);
          voiceResult(
            await runAtomCommand(appAtomRegistry, threadEnvironment.updateMetadata, {
              environmentId,
              input: { threadId, modelSelection: action.modelSelection },
            }),
          );
          return { threadId, modelSelection: action.modelSelection };
        }
        case "open_thread":
          await openThread(threadId);
          return { opened: threadId };
        case "read_thread": {
          const projection = voiceResult(
            await runAtomCommand(appAtomRegistry, readProjection, {
              environmentId,
              input: { threadId },
            }),
          );
          return {
            title: projection.thread.title,
            modelSelection: projection.thread.modelSelection,
            messages: projection.messages
              .slice(-12)
              .map((message) => ({ role: message.role, text: message.text.slice(0, 6000) })),
            error: thread?.runtime?.lastError,
            needsApproval: thread?.hasPendingApprovals,
            needsInput: thread?.hasPendingUserInput,
          };
        }
        case "send_message": {
          if (!thread || thread.archivedAt)
            throw new Error("Restore this thread before sending a message.");
          voiceResult(
            await runAtomCommand(appAtomRegistry, threadEnvironment.startTurn, {
              environmentId,
              input: {
                threadId,
                message: {
                  messageId: MessageId.make(randomUUID()),
                  role: "user",
                  text: action.message,
                  attachments: [],
                },
                runtimeMode: thread.runtimeMode,
                interactionMode: thread.interactionMode,
                dispatchMode: "queue",
              },
            }),
          );
          return { accepted: true, threadId };
        }
        case "settle_thread":
          voiceResult(
            await runAtomCommand(appAtomRegistry, threadEnvironment.settle, {
              environmentId,
              input: { threadId },
            }),
          );
          break;
        case "unsettle_thread":
          voiceResult(
            await runAtomCommand(appAtomRegistry, threadEnvironment.unsettle, {
              environmentId,
              input: { threadId, reason: "user" },
            }),
          );
          break;
        case "archive_thread":
          if (!threadRuntimeCanArchive(thread?.runtime))
            throw new Error("This agent is active. Ask whether to interrupt it before archiving.");
          voiceResult(
            await runAtomCommand(appAtomRegistry, threadEnvironment.archive, {
              environmentId,
              input: { threadId },
            }),
          );
          break;
        case "unarchive_thread":
          voiceResult(
            await runAtomCommand(appAtomRegistry, threadEnvironment.unarchive, {
              environmentId,
              input: { threadId },
            }),
          );
          break;
        case "interrupt_thread":
          voiceResult(
            await runAtomCommand(appAtomRegistry, threadEnvironment.interruptTurn, {
              environmentId,
              input: { threadId },
            }),
          );
          break;
      }
      return { completed: action.action, threadId };
    };
  }

  return { createVoiceActions, createVoiceSessionCommand, syncVoiceHistoryCommand };
}
