import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Migrator from "effect/sql/Migrator";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as DatabaseMigrationProgress from "./DatabaseMigrationProgress.ts";
import {
  DATABASE_MIGRATIONS_FINISHED_MESSAGE,
  DATABASE_MIGRATIONS_STARTED_MESSAGE,
  formatDatabaseMigrationProgress,
} from "@t3tools/shared/databaseMigrationLog";
import {
  reconciledV2PreviewHistory,
  reconcileV2PreviewMigration,
} from "./reconcileV2PreviewMigration.ts";

const migrationEntries = [
  [1, "OrchestrationEvents", () => import("./Migrations/001_OrchestrationEvents.ts")],
  [
    2,
    "OrchestrationCommandReceipts",
    () => import("./Migrations/002_OrchestrationCommandReceipts.ts"),
  ],
  [3, "CheckpointDiffBlobs", () => import("./Migrations/003_CheckpointDiffBlobs.ts")],
  [4, "ProviderSessionRuntime", () => import("./Migrations/004_ProviderSessionRuntime.ts")],
  [5, "Projections", () => import("./Migrations/005_Projections.ts")],
  [
    6,
    "ProjectionThreadSessionRuntimeModeColumns",
    () => import("./Migrations/006_ProjectionThreadSessionRuntimeModeColumns.ts"),
  ],
  [
    7,
    "ProjectionThreadMessageAttachments",
    () => import("./Migrations/007_ProjectionThreadMessageAttachments.ts"),
  ],
  [
    8,
    "ProjectionThreadActivitySequence",
    () => import("./Migrations/008_ProjectionThreadActivitySequence.ts"),
  ],
  [9, "ProviderSessionRuntimeMode", () => import("./Migrations/009_ProviderSessionRuntimeMode.ts")],
  [
    10,
    "ProjectionThreadsRuntimeMode",
    () => import("./Migrations/010_ProjectionThreadsRuntimeMode.ts"),
  ],
  [
    11,
    "OrchestrationThreadCreatedRuntimeMode",
    () => import("./Migrations/011_OrchestrationThreadCreatedRuntimeMode.ts"),
  ],
  [
    12,
    "ProjectionThreadsInteractionMode",
    () => import("./Migrations/012_ProjectionThreadsInteractionMode.ts"),
  ],
  [
    13,
    "ProjectionThreadProposedPlans",
    () => import("./Migrations/013_ProjectionThreadProposedPlans.ts"),
  ],
  [
    14,
    "ProjectionThreadProposedPlanImplementation",
    () => import("./Migrations/014_ProjectionThreadProposedPlanImplementation.ts"),
  ],
  [
    15,
    "ProjectionTurnsSourceProposedPlan",
    () => import("./Migrations/015_ProjectionTurnsSourceProposedPlan.ts"),
  ],
  [
    16,
    "CanonicalizeModelSelections",
    () => import("./Migrations/016_CanonicalizeModelSelections.ts"),
  ],
  [
    17,
    "ProjectionThreadsArchivedAt",
    () => import("./Migrations/017_ProjectionThreadsArchivedAt.ts"),
  ],
  [
    18,
    "ProjectionThreadsArchivedAtIndex",
    () => import("./Migrations/018_ProjectionThreadsArchivedAtIndex.ts"),
  ],
  [
    19,
    "ProjectionSnapshotLookupIndexes",
    () => import("./Migrations/019_ProjectionSnapshotLookupIndexes.ts"),
  ],
  [20, "AuthAccessManagement", () => import("./Migrations/020_AuthAccessManagement.ts")],
  [21, "AuthSessionClientMetadata", () => import("./Migrations/021_AuthSessionClientMetadata.ts")],
  [
    22,
    "AuthSessionLastConnectedAt",
    () => import("./Migrations/022_AuthSessionLastConnectedAt.ts"),
  ],
  [
    23,
    "ProjectionThreadShellSummary",
    () => import("./Migrations/023_ProjectionThreadShellSummary.ts"),
  ],
  [
    24,
    "BackfillProjectionThreadShellSummary",
    () => import("./Migrations/024_BackfillProjectionThreadShellSummary.ts"),
  ],
  [
    25,
    "CleanupInvalidProjectionPendingApprovals",
    () => import("./Migrations/025_CleanupInvalidProjectionPendingApprovals.ts"),
  ],
  [
    26,
    "CanonicalizeModelSelectionOptions",
    () => import("./Migrations/026_CanonicalizeModelSelectionOptions.ts"),
  ],
  [
    27,
    "ProviderSessionRuntimeInstanceId",
    () => import("./Migrations/027_ProviderSessionRuntimeInstanceId.ts"),
  ],
  [
    28,
    "ProjectionThreadSessionInstanceId",
    () => import("./Migrations/028_ProjectionThreadSessionInstanceId.ts"),
  ],
  [
    29,
    "ProjectionThreadDetailOrderingIndexes",
    () => import("./Migrations/029_ProjectionThreadDetailOrderingIndexes.ts"),
  ],
  [
    30,
    "ProjectionThreadShellArchiveIndexes",
    () => import("./Migrations/030_ProjectionThreadShellArchiveIndexes.ts"),
  ],
  [31, "AuthAuthorizationScopes", () => import("./Migrations/031_AuthAuthorizationScopes.ts")],
  [
    32,
    "AuthPairingProofKeyThumbprint",
    () => import("./Migrations/032_AuthPairingProofKeyThumbprint.ts"),
  ],
  [33, "ProjectionThreadsSettled", () => import("./Migrations/033_ProjectionThreadsSettled.ts")],
  [34, "ProjectionThreadsSnoozed", () => import("./Migrations/034_ProjectionThreadsSnoozed.ts")],
  [
    35,
    "ProjectionThreadTitleRegeneration",
    () => import("./Migrations/035_ProjectionThreadTitleRegeneration.ts"),
  ],
  [36, "ProjectionThreadsPinned", () => import("./Migrations/036_ProjectionThreadsPinned.ts")],
  [
    37,
    "ProjectionTurnsKeysetIndex",
    () => import("./Migrations/037_ProjectionTurnsKeysetIndex.ts"),
  ],
  [
    38,
    "ProjectionThreadsPinOrderKey",
    () => import("./Migrations/038_ProjectionThreadsPinOrderKey.ts"),
  ],
  [
    39,
    "ProjectionProjectsDefaultThreadEnvMode",
    () => import("./Migrations/039_ProjectionProjectsDefaultThreadEnvMode.ts"),
  ],
  [
    40,
    "ProjectionProjectFaviconPath",
    () => import("./Migrations/040_ProjectionProjectFaviconPath.ts"),
  ],
  [
    41,
    "AuthSessionClientConnection",
    () => import("./Migrations/041_AuthSessionClientConnection.ts"),
  ],
  [
    42,
    "ProjectionThreadLinkedPullRequest",
    () => import("./Migrations/042_ProjectionThreadLinkedPullRequest.ts"),
  ],
  [
    43,
    "ProjectionThreadsUnsettledAt",
    () => import("./Migrations/043_ProjectionThreadsUnsettledAt.ts"),
  ],
  [
    44,
    "ClearAutomaticProjectModelDefaults",
    () => import("./Migrations/044_ClearAutomaticProjectModelDefaults.ts"),
  ],
  [
    45,
    "ProjectionProjectsAutoPull",
    () => import("./Migrations/045_ProjectionProjectsAutoPull.ts"),
  ],
  [
    46,
    "RepairAutomaticSettlementTimestamps",
    () => import("./Migrations/046_RepairAutomaticSettlementTimestamps.ts"),
  ],
  [47, "ProjectionProjectIcon", () => import("./Migrations/047_ProjectionProjectIcon.ts")],
  [
    48,
    "ProjectionThreadBranchPullRequest",
    () => import("./Migrations/048_ProjectionThreadBranchPullRequest.ts"),
  ],
  [
    49,
    "ProjectionThreadsActiveOrderKey",
    () => import("./Migrations/049_ProjectionThreadsActiveOrderKey.ts"),
  ],
  [
    50,
    "ProjectionThreadPullRequests",
    () => import("./Migrations/050_ProjectionThreadPullRequests.ts"),
  ],
  [
    51,
    "ProjectionThreadMessageContext",
    () => import("./Migrations/051_ProjectionThreadMessageContext.ts"),
  ],
  [
    52,
    "ProjectionThreadTitleState",
    () => import("./Migrations/052_ProjectionThreadTitleState.ts"),
  ],
  [53, "PullRequestFilesViewed", () => import("./Migrations/053_PullRequestFilesViewed.ts")],
  [
    54,
    "ProjectionThreadsAutoSettleDisabledAt",
    () => import("./Migrations/054_ProjectionThreadsAutoSettleDisabledAt.ts"),
  ],
  // Preserve this migration's schema. Future V2 schema changes need new migrations.
  [55, "OrchestrationV2", () => import("./Migrations/055_OrchestrationV2.ts")],
  [
    56,
    "RemoveRedundantProjectionIndexes",
    () => import("./Migrations/056_RemoveRedundantProjectionIndexes.ts"),
  ],
  [57, "ScheduledTaskWebhooks", () => import("./Migrations/057_ScheduledTaskWebhooks.ts")],
  [58, "WebhookRelayDeliveries", () => import("./Migrations/058_WebhookRelayDeliveries.ts")],
  [59, "McpAppModelContext", () => import("./Migrations/059_McpAppModelContext.ts")],
  [
    60,
    "ThreadSnapshotWindowIndexes",
    () => import("./Migrations/060_ThreadSnapshotWindowIndexes.ts"),
  ],
  [61, "PullRequestReviewGuides", () => import("./Migrations/061_PullRequestReviewGuides.ts")],
  [62, "ThreadFailureLookupIndex", () => import("./Migrations/062_ThreadFailureLookupIndex.ts")],
  [63, "DropUnusedV1Projections", () => import("./Migrations/063_DropUnusedV1Projections.ts")],
  // Preserve both branches' released migration histories after their shared id 63.
  [64, "Workflows", () => import("./Migrations/063_Workflows.ts")],
  [
    65,
    "DropUnusedV1ProjectionsAfterForkWorkflows",
    () => import("./Migrations/063_DropUnusedV1Projections.ts"),
  ],
  [
    66,
    "CanonicalizeThreadPullRequestLinks",
    () => import("./Migrations/064_CanonicalizeThreadPullRequestLinks.ts"),
  ],
  [67, "CodexUsageNativeTurnIndex", () => import("./Migrations/065_CodexUsageNativeTurnIndex.ts")],
  [
    68,
    "RepairClientSettlementTimestamps",
    () => import("./Migrations/066_RepairClientSettlementTimestamps.ts"),
  ],
  [69, "WebhookDedupe", () => import("./Migrations/067_WebhookDedupe.ts")],
  [70, "ShellStopRequestIndex", () => import("./Migrations/068_ShellStopRequestIndex.ts")],
  [71, "EnsureThreadArtifacts", () => import("./Migrations/071_EnsureThreadArtifacts.ts")],
  [72, "ThreadMessageSearch", () => import("./Migrations/069_ThreadMessageSearch.ts")],
  [73, "PeerLinks", () => import("./Migrations/070_PeerLinks.ts")],
  [74, "PeerLinkFence", () => import("./Migrations/071_PeerLinkFence.ts")],
  [75, "WaitingLinkRequestIndex", () => import("./Migrations/072_WaitingLinkRequestIndex.ts")],
  [76, "ActiveTurnItemIndexes", () => import("./Migrations/073_ActiveTurnItemIndexes.ts")],
  [
    77,
    "ExcludeAttachmentPlaceholdersFromSearch",
    () => import("./Migrations/074_ExcludeAttachmentPlaceholdersFromSearch.ts"),
  ],
  [78, "SubagentDeliveryState", () => import("./Migrations/075_SubagentDeliveryState.ts")],
  [
    79,
    "ProjectionProjectsPinArchive",
    () => import("./Migrations/076_ProjectionProjectsPinArchive.ts"),
  ],
  [
    80,
    "RepairBooleanSettledOverride",
    () => import("./Migrations/077_RepairBooleanSettledOverride.ts"),
  ],
  [
    81,
    "DropOrchestrationEventCorrelationIndex",
    () => import("./Migrations/078_DropOrchestrationEventCorrelationIndex.ts"),
  ],
  [82, "DelegatedRecoveryIndexes", () => import("./Migrations/079_DelegatedRecoveryIndexes.ts")],
  [83, "ScheduledTaskThreadMode", () => import("./Migrations/080_ScheduledTaskThreadMode.ts")],
  [
    84,
    "ProjectionMessageSearchText",
    () => import("./Migrations/081_ProjectionMessageSearchText.ts"),
  ],
  [85, "TurnItemConversationIndex", () => import("./Migrations/082_TurnItemConversationIndex.ts")],
  [86, "CommandReadIndexes", () => import("./Migrations/083_CommandReadIndexes.ts")],
  [87, "LastExecutedRunIndex", () => import("./Migrations/084_LastExecutedRunIndex.ts")],
  [88, "TurnItemCounts", () => import("./Migrations/085_TurnItemCounts.ts")],
  [89, "QueuedTurnInputIndex", () => import("./Migrations/086_QueuedTurnInputIndex.ts")],
  [
    90,
    "ProjectionProjectsCustomTitle",
    () => import("./Migrations/087_ProjectionProjectsCustomTitle.ts"),
  ],
  [91, "TurnItemTypeStatusIndex", () => import("./Migrations/088_TurnItemTypeStatusIndex.ts")],
  [92, "ShellThreadReadIndexes", () => import("./Migrations/089_ShellThreadReadIndexes.ts")],
  [93, "AuthConnectDevices", () => import("./Migrations/090_AuthConnectDevices.ts")],
  [94, "AuthConnectDeniedRequests", () => import("./Migrations/091_AuthConnectDeniedRequests.ts")],
  [
    95,
    "QueuedTurnInputIndexJsonValid",
    () => import("./Migrations/092_QueuedTurnInputIndexJsonValid.ts"),
  ],
  [96, "ProviderTurnAttemptIndex", () => import("./Migrations/093_ProviderTurnAttemptIndex.ts")],
  [
    97,
    "TurnItemMessageOrdinalIndex",
    () => import("./Migrations/094_TurnItemMessageOrdinalIndex.ts"),
  ],
  [98, "TurnItemInlineWorkOutput", () => import("./Migrations/095_TurnItemInlineWorkOutput.ts")],
  [
    99,
    "RepairStaleTitleRegeneration",
    () => import("./Migrations/096_RepairStaleTitleRegeneration.ts"),
  ],
  [100, "IssueTrackerBindings", () => import("./Migrations/097_IssueTrackerBindings.ts")],
  [101, "ActiveShellIndexIndexes", () => import("./Migrations/098_ActiveShellIndexIndexes.ts")],
  [102, "BackgroundRecoveryIndexes", () => import("./Migrations/099_BackgroundRecoveryIndexes.ts")],
  [103, "TurnStartReadIndexes", () => import("./Migrations/100_TurnStartReadIndexes.ts")],
  [104, "DelegatedTaskReadIndexes", () => import("./Migrations/101_DelegatedTaskReadIndexes.ts")],
  [105, "ThreadItemCounts", () => import("./Migrations/102_ThreadItemCounts.ts")],
  [
    106,
    "IssueTrackerAdditionalScopes",
    () => import("./Migrations/103_IssueTrackerAdditionalScopes.ts"),
  ],
  [
    107,
    "ProjectionProjectsTrackedFolders",
    () => import("./Migrations/104_ProjectionProjectsTrackedFolders.ts"),
  ],
  [108, "TaskFolders", () => import("./Migrations/105_TaskFolders.ts")],
  [109, "WorktreePathKeyIndex", () => import("./Migrations/106_WorktreePathKeyIndex.ts")],
  [110, "DeferredSlashCommandIndex", () => import("./Migrations/107_DeferredSlashCommandIndex.ts")],
  [111, "AgentFeedback", () => import("./Migrations/108_AgentFeedback.ts")],
  [112, "IssueTrackerAccounts", () => import("./Migrations/109_IssueTrackerAccounts.ts")],
  [113, "Workflows", () => import("./Migrations/110_Workflows.ts")],
  [114, "SupersededRunAttemptIndex", () => import("./Migrations/111_SupersededRunAttemptIndex.ts")],
  [115, "LayoutCommandApprovals", () => import("./Migrations/112_LayoutCommandApprovals.ts")],
  [116, "WorkflowSkippedRuns", () => import("./Migrations/113_WorkflowSkippedRuns.ts")],
  [117, "WorkflowRunIndexes", () => import("./Migrations/114_WorkflowRunIndexes.ts")],
  [118, "WorkflowRunTags", () => import("./Migrations/115_WorkflowRunTags.ts")],
  [119, "ForkHistoryMembership", () => import("./Migrations/116_ForkHistoryMembership.ts")],
  [120, "WorkflowMailSender", () => import("./Migrations/117_WorkflowMailSender.ts")],
  [121, "WorkflowPools", () => import("./Migrations/118_WorkflowPools.ts")],
  [122, "WorkflowRunSubject", () => import("./Migrations/119_WorkflowRunSubject.ts")],
  [
    123,
    "PeerLinkReachabilityErrors",
    () => import("./Migrations/120_PeerLinkReachabilityErrors.ts"),
  ],
  [124, "AgentFeedbackErrorCode", () => import("./Migrations/121_AgentFeedbackErrorCode.ts")],
  [125, "WorkflowOpenedRunReceipts", () => import("./Migrations/122_WorkflowOpenedRunReceipts.ts")],
  [126, "WorkflowRunTagIndex", () => import("./Migrations/123_WorkflowRunTagIndex.ts")],
  [127, "PullRequestThreadIndex", () => import("./Migrations/124_PullRequestThreadIndex.ts")],
  [
    128,
    "WorkflowRunReferenceLookup",
    () => import("./Migrations/125_WorkflowRunReferenceLookup.ts"),
  ],
  [
    129,
    "ScheduledTaskPendingOutcome",
    () => import("./Migrations/126_ScheduledTaskPendingOutcome.ts"),
  ],
  [130, "ScheduledRunPromptIndex", () => import("./Migrations/127_ScheduledRunPromptIndex.ts")],
  [
    131,
    "RunRestartContinuationIndex",
    () => import("./Migrations/128_RunRestartContinuationIndex.ts"),
  ],
  [132, "PendingSettleScripts", () => import("./Migrations/129_PendingSettleScripts.ts")],
  [133, "CleanMessageSearchIndex", () => import("./Migrations/130_CleanMessageSearchIndex.ts")],
  [134, "WorkflowRunResultPreviews", () => import("./Migrations/131_WorkflowRunResultPreviews.ts")],
  [
    135,
    "DropCommandReceiptSequenceIndex",
    () => import("./Migrations/132_DropCommandReceiptSequenceIndex.ts"),
  ],
  [
    136,
    "StripStoredToolOutputImageBytes",
    () => import("./Migrations/133_StripStoredToolOutputImageBytes.ts"),
  ],
  [
    137,
    "RefreshLinkLabelSearchText",
    () => import("./Migrations/134_RefreshLinkLabelSearchText.ts"),
  ],
  [138, "ScheduledTaskGateScript", () => import("./Migrations/135_ScheduledTaskGateScript.ts")],
  [
    139,
    "DropUnusedNodeAndTurnItemIndexes",
    () => import("./Migrations/136_DropUnusedNodeAndTurnItemIndexes.ts"),
  ],
  [140, "EffectClaimIndex", () => import("./Migrations/137_EffectClaimIndex.ts")],
  [
    141,
    "ActiveShellIndexDelegatedFrom",
    () => import("./Migrations/138_ActiveShellIndexDelegatedFrom.ts"),
  ],
  [
    142,
    "TurnItemFoldPlanningIndexes",
    () => import("./Migrations/139_TurnItemFoldPlanningIndexes.ts"),
  ],
  [143, "LimitRecoveryWakeIndex", () => import("./Migrations/140_LimitRecoveryWakeIndex.ts")],
  [144, "PendingHandoffIndex", () => import("./Migrations/141_PendingHandoffIndex.ts")],
  [145, "ThreadWorktreeLookupIndex", () => import("./Migrations/142_ThreadWorktreeLookupIndex.ts")],
  [146, "IssueThreadIndex", () => import("./Migrations/143_IssueThreadIndex.ts")],
  [147, "ScheduledTaskSendMode", () => import("./Migrations/144_ScheduledTaskSendMode.ts")],
  [
    148,
    "SubagentResultTransferIndex",
    () => import("./Migrations/145_SubagentResultTransferIndex.ts"),
  ],
  [149, "EffectOutboxPruneIndex", () => import("./Migrations/146_EffectOutboxPruneIndex.ts")],
  [150, "WorkflowStepThreadIndex", () => import("./Migrations/147_WorkflowStepThreadIndex.ts")],
  [151, "HomeWidgets", () => import("./Migrations/148_HomeWidgets.ts")],
  [
    152,
    "HomeWidgetInlineWorkOutput",
    () => import("./Migrations/149_HomeWidgetInlineWorkOutput.ts"),
  ],
  [153, "ActiveThreadGroupIndex", () => import("./Migrations/150_ActiveThreadGroupIndex.ts")],
  [154, "WebhookTaskDueIndex", () => import("./Migrations/151_WebhookTaskDueIndex.ts")],
  [155, "GuestShareLookupIndex", () => import("./Migrations/152_GuestShareLookupIndex.ts")],
  [156, "RunUpdatedEventIndex", () => import("./Migrations/153_RunUpdatedEventIndex.ts")],
  [
    157,
    "WorkflowRunsByWorkflowIndex",
    () => import("./Migrations/154_WorkflowRunsByWorkflowIndex.ts"),
  ],
  [158, "WorkflowExpiryIndexes", () => import("./Migrations/155_WorkflowExpiryIndexes.ts")],
  [159, "WorkflowRunningStepIndex", () => import("./Migrations/156_WorkflowRunningStepIndex.ts")],
  [160, "FreshContextRunIndex", () => import("./Migrations/157_FreshContextRunIndex.ts")],
  [
    161,
    "WorkflowRunsParentWaitIndex",
    () => import("./Migrations/158_WorkflowRunsParentWaitIndex.ts"),
  ],
  [162, "LiveRunForkIndex", () => import("./Migrations/159_LiveRunForkIndex.ts")],
  [
    163,
    "ProjectSettledThreadsIndex",
    () => import("./Migrations/160_ProjectSettledThreadsIndex.ts"),
  ],
  [
    164,
    "TimelineHistoryReadIndexes",
    () => import("./Migrations/161_TimelineHistoryReadIndexes.ts"),
  ],
  [
    165,
    "LegacyCommandReceiptsIndex",
    () => import("./Migrations/162_LegacyCommandReceiptsIndex.ts"),
  ],
  [166, "ThreadMessageCjkSearch", () => import("./Migrations/163_ThreadMessageCjkSearch.ts")],
  [
    167,
    "ProviderThreadNativeIdIndex",
    () => import("./Migrations/164_ProviderThreadNativeIdIndex.ts"),
  ],
  [168, "ProviderTurnUsageIndex", () => import("./Migrations/165_ProviderTurnUsageIndex.ts")],
  [
    169,
    "PendingMergeBackTransferIndex",
    () => import("./Migrations/166_PendingMergeBackTransferIndex.ts"),
  ],
  [170, "RemoteDelegatedTaskIndex", () => import("./Migrations/167_RemoteDelegatedTaskIndex.ts")],
  [171, "TurnPlanningIndexes", () => import("./Migrations/168_TurnPlanningIndexes.ts")],
  [172, "LiveWindowReadIndexes", () => import("./Migrations/169_LiveWindowReadIndexes.ts")],
  [173, "TaskFolderBaseBranch", () => import("./Migrations/170_TaskFolderBaseBranch.ts")],
  [
    174,
    "DeletedThreadWorktreeIndex",
    () => import("./Migrations/171_DeletedThreadWorktreeIndex.ts"),
  ],
  [
    175,
    "PullRequestWatchCandidateIndex",
    () => import("./Migrations/172_PullRequestWatchCandidateIndex.ts"),
  ],
  [176, "RemoteResultIndex", () => import("./Migrations/173_RemoteResultIndex.ts")],
  [177, "DeletedThreadIndex", () => import("./Migrations/174_DeletedThreadIndex.ts")],
  [178, "RunProviderInstanceIndex", () => import("./Migrations/175_RunProviderInstanceIndex.ts")],
  [179, "WorkflowStepThreadIndexes", () => import("./Migrations/176_WorkflowStepThreadIndexes.ts")],
  [
    180,
    "ProviderAutoUpdateReleases",
    () => import("./Migrations/177_ProviderAutoUpdateReleases.ts"),
  ],
  [181, "ScheduledTaskCreatedFrom", () => import("./Migrations/178_ScheduledTaskCreatedFrom.ts")],
  [182, "ContextHandoffWindowIndex", () => import("./Migrations/179_ContextHandoffWindowIndex.ts")],
  [
    183,
    "ScopedMessageSearchThreadTriggers",
    () => import("./Migrations/180_ScopedMessageSearchThreadTriggers.ts"),
  ],
  [184, "RefreshEscapeSearchText", () => import("./Migrations/181_RefreshEscapeSearchText.ts")],
  [185, "WorkflowStepMessage", () => import("./Migrations/182_WorkflowStepMessage.ts")],
  [
    186,
    "DeletedThreadCleanupClaims",
    () => import("./Migrations/183_DeletedThreadCleanupClaims.ts"),
  ],
  [
    187,
    "LatestAuthoredMessageIndex",
    () => import("./Migrations/184_LatestAuthoredMessageIndex.ts"),
  ],
  [188, "FewerEventIndexWrites", () => import("./Migrations/185_FewerEventIndexWrites.ts")],
  [189, "ResumingMessageIndex", () => import("./Migrations/186_ResumingMessageIndex.ts")],
  [
    190,
    "RunningNativeSubagentIndex",
    () => import("./Migrations/187_RunningNativeSubagentIndex.ts"),
  ],
] as const;

export const migrationManifest = migrationEntries.map(([id, name]) => [id, name] as const);

// Fork ids: upstream's list mapped through forkIdForUpstream.
// Startup screens warn before steps that scan or rewrite every turn item, event, or message.
const LONG_MIGRATION_IDS: ReadonlySet<number> = new Set([
  60, 62, 66, 68, 70, 72, 75, 76, 84, 85, 88, 89, 91, 95, 97, 98, 102, 133, 136, 137, 142, 152, 156,
  164, 166, 168, 171, 184, 187, 188, 189,
]);

// The newest migration that can outlast the fixed 30-minute deadline of older service launchers on
// a large database. Under one, a remote update refuses a large database with it pending. Move this
// to a newer migration that rebuilds indexes over every turn item, event, or message.
export const LATEST_DEADLINE_BREAKING_MIGRATION_ID = 142;

// Node accounts for the process's cgroup limit. Leave room for the WAL and other allocations.
export const migrationPrefetchBytes = (availableBytes: number) => Math.floor(availableBytes * 0.75);

// SQLite skips overflow pages during index builds, defeating filesystem read-ahead.
// Closing another descriptor here would drop SQLite's POSIX locks. Only a child opens the file.
const migrationPrefetch = Effect.fn("migrationPrefetch")(
  function* () {
    const platform = yield* HostProcess.Platform;
    if (platform !== "darwin" && platform !== "linux") return;
    const spawner = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
    if (Option.isNone(spawner)) return;
    const sql = yield* SqlClient.SqlClient;
    const [db] = yield* sql<{ file: string; bytes: number }>`
      SELECT file, page_count * page_size AS bytes
      FROM pragma_database_list, pragma_page_count, pragma_page_size
      WHERE name = 'main'
    `;
    const MiB = 1024 * 1024;
    if (!db?.file || db.bytes < 128 * MiB) return;
    const readCommand = (skip: number, count: number) =>
      ChildProcess.make(
        "/bin/dd",
        [`if=${db.file}`, "of=/dev/null", `bs=${MiB}`, `skip=${skip}`, `count=${count}`],
        {
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
          ...(platform === "linux" ? { forceKillAfter: "2 seconds" } : {}),
        },
      );

    if (platform === "darwin") {
      const totalMemory = yield* HostProcess.TotalMemoryBytes;
      yield* spawner.value.spawn(readCommand(0, Math.floor(totalMemory() / 2 / MiB)));
      return;
    }

    const available = yield* HostProcess.AvailableMemoryBytes;
    const count = Math.min(
      Math.ceil(db.bytes / (4 * MiB)),
      Math.floor(migrationPrefetchBytes(available()) / (4 * MiB)),
    );
    if (count < 1) return;
    // exitCode scopes each child to its read so a failure stops the other readers before migrations run.
    const read = Effect.fn("Migrations.readRange")(function* (skip: number) {
      const code = yield* spawner.value.exitCode(readCommand(skip, count));
      if (code !== 0) return yield* Effect.fail(code);
    });
    return Effect.forEach([0, count, 2 * count, 3 * count], read, {
      concurrency: "unbounded",
      discard: true,
    }).pipe(Effect.ignore);
  },
  Effect.catch(() => Effect.undefined),
);

const makeMigrationLoader = (throughId?: number): Migrator.Loader<never> =>
  Effect.succeed(
    migrationEntries
      .filter(([id]) => throughId === undefined || id <= throughId)
      .map(([id, name, load]) => [id, name, Effect.promise(load)] as const),
  );

const FIRST_V2_MIGRATION_ID = 55;
const manifestNames = new Map<number, string>(migrationManifest);
export const BUILD_MIGRATION_HEAD = Math.max(...migrationManifest.map(([id]) => id));
type MigrationRow = { readonly id: number; readonly name: string };

// Upstream ids after the shared 63 sit below the fork's: +2 through 68, +3 past the fork's 71.
const forkIdForUpstream = (id: number) => (id < 64 ? id : id < 69 ? id + 2 : id + 3);

// Upstream ledgers pass here and are moved onto fork ids by reconcileUpstreamMigrationIds.
const isMigrationNameCompatible = (id: number, expected: string, recorded: string | undefined) =>
  recorded === expected ||
  (id === 63 && expected === "DropUnusedV1Projections" && recorded === "Workflows") ||
  (recorded !== undefined && manifestNames.get(forkIdForUpstream(id)) === recorded);

// The ledger as the two fork repairs below leave it, so the history guard, which also runs before
// them and on read-only databases, accepts exactly what they fix. Keep the three in step.
function repairedForkHistory(recorded: ReadonlyArray<MigrationRow>): ReadonlyArray<MigrationRow> {
  return recorded.flatMap((row) => {
    if (row.id === 61 && row.name === "Workflows")
      return [{ id: 61, name: "PullRequestReviewGuides" }];
    if (row.id === 62 && (row.name === "Workflows" || row.name === "ThreadArtifacts"))
      return [{ id: 62, name: "ThreadFailureLookupIndex" }];
    return row.id === 64 && row.name === "EnsureThreadArtifacts" ? [] : [row];
  });
}

// Earlier fork builds assigned workflows ids that upstream later used for other tables.
// Migration 64 creates any workflow table that is missing.
const reconcileForkWorkflowMigration = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const ledger = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (ledger.length === 0) return;
  const collisions = yield* sql<{ migration_id: number }>`SELECT migration_id
    FROM effect_sql_migrations WHERE name = 'Workflows' AND migration_id IN (61, 62)`;
  if (collisions.length === 0) return;
  yield* sql.withTransaction(
    Effect.gen(function* () {
      for (const row of collisions) {
        if (row.migration_id === 61) {
          yield* (yield* Effect.promise(
            () => import("./Migrations/061_PullRequestReviewGuides.ts"),
          )).default;
          yield* sql`UPDATE effect_sql_migrations SET name = 'PullRequestReviewGuides'
          WHERE migration_id = 61 AND name = 'Workflows'`;
        } else {
          const indexes = yield* sql`SELECT name FROM sqlite_master WHERE type = 'index'
          AND name = 'orchestration_v2_projection_turn_items_failed_error_idx'`;
          if (indexes.length === 0)
            yield* (yield* Effect.promise(
              () => import("./Migrations/062_ThreadFailureLookupIndex.ts"),
            )).default;
          yield* sql`UPDATE effect_sql_migrations SET name = 'ThreadFailureLookupIndex'
          WHERE migration_id = 62 AND name = 'Workflows'`;
        }
      }
    }),
  );
});

// Local artifact builds recorded 62 and 64 under ids that belong to other migrations. Dropping
// the 64 row lets the migrator run 64 onward, which is safe because they are all idempotent
// against those databases, and migration 71 keeps the existing thread_artifacts table.
const reconcileForkArtifactMigrations = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const ledger = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (ledger.length === 0) return;
  yield* sql.withTransaction(
    Effect.gen(function* () {
      const collisions = yield* sql`SELECT migration_id FROM effect_sql_migrations
        WHERE migration_id = 62 AND name = 'ThreadArtifacts'`;
      if (collisions.length > 0) {
        const indexes = yield* sql`SELECT name FROM sqlite_master WHERE type = 'index'
          AND name = 'orchestration_v2_projection_turn_items_failed_error_idx'`;
        if (indexes.length === 0)
          yield* (yield* Effect.promise(
            () => import("./Migrations/062_ThreadFailureLookupIndex.ts"),
          )).default;
        yield* sql`UPDATE effect_sql_migrations SET name = 'ThreadFailureLookupIndex'
          WHERE migration_id = 62 AND name = 'ThreadArtifacts'`;
      }
      yield* sql`DELETE FROM effect_sql_migrations
        WHERE migration_id = 64 AND name = 'EnsureThreadArtifacts'`;
    }),
  );
});

// The migrator skips every id up to the highest recorded one, so an upstream ledger
// (ids after shared 63) applies the fork's own migrations first, then moves its
// rows to their fork ids in one transaction.
const reconcileUpstreamMigrationIds = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const ledger = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (ledger.length === 0) return;
  const rows = yield* sql<{ readonly migration_id: number; readonly name: string }>`
    SELECT migration_id, name FROM effect_sql_migrations WHERE migration_id >= 64
  `;
  const moves = migrationManifest.flatMap(([to, name]) =>
    to < 66 || to === 71 ? [] : [[to < 71 ? to - 2 : to - 3, to, name] as const],
  );
  const pending = moves.flatMap(([from, to, name]) =>
    rows.some((row) => row.migration_id === from && row.name === name) ? [{ from, to, name }] : [],
  );
  if (pending.length === 0) return;
  const movingSources = new Set<number>(pending.map(({ from }) => from));
  const invalidTarget = pending.find(({ to, name }) => {
    const target = rows.find((row) => row.migration_id === to);
    return (
      target !== undefined &&
      target.name !== name &&
      !(
        movingSources.has(to) &&
        pending.some((move) => move.from === to && move.name === target.name)
      )
    );
  });
  if (invalidTarget) {
    return yield* new Migrator.MigrationError({
      kind: "BadState",
      message: `Cannot remap upstream migration ${invalidTarget.name} from ${invalidTarget.from}; migration ${invalidTarget.to} is already recorded with a different name.`,
    });
  }
  const needsArtifactMigration =
    pending.some(({ to }) => to > 71) &&
    !rows.some((row) => row.migration_id === 71 && row.name === "EnsureThreadArtifacts");
  yield* sql.withTransaction(
    Effect.gen(function* () {
      if (needsArtifactMigration)
        yield* (yield* Effect.promise(() => import("./Migrations/071_EnsureThreadArtifacts.ts")))
          .default;
      if (!rows.some((row) => row.migration_id === 64 && row.name === "Workflows")) {
        yield* (yield* Effect.promise(() => import("./Migrations/063_Workflows.ts"))).default;
      }
      if (
        !rows.some(
          (row) =>
            row.migration_id === 65 && row.name === "DropUnusedV1ProjectionsAfterForkWorkflows",
        )
      ) {
        yield* (yield* Effect.promise(() => import("./Migrations/063_DropUnusedV1Projections.ts")))
          .default;
      }
      for (const { from, to, name } of pending.toSorted((a, b) => b.from - a.from)) {
        if (rows.some((row) => row.migration_id === to && row.name === name)) {
          yield* sql`DELETE FROM effect_sql_migrations WHERE migration_id = ${from} AND name = ${name}`;
        } else {
          yield* sql`UPDATE effect_sql_migrations SET migration_id = ${to}
            WHERE migration_id = ${from} AND name = ${name}`;
        }
      }
      if (needsArtifactMigration) {
        yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (71, 'EnsureThreadArtifacts')`;
      }
      if (!rows.some((row) => row.migration_id === 64 && row.name === "Workflows")) {
        yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (64, 'Workflows')`;
      }
      if (
        !rows.some(
          (row) =>
            row.migration_id === 65 && row.name === "DropUnusedV1ProjectionsAfterForkWorkflows",
        )
      ) {
        yield* sql`INSERT INTO effect_sql_migrations (migration_id, name)
          VALUES (65, 'DropUnusedV1ProjectionsAfterForkWorkflows')`;
      }
    }),
  );
});

// A track switch is safe only when this build knows the recorded V2 history. Older
// databases can have site-local migrations before V2, so those remain warnings.
export function checkMigrationHistory(
  recorded: ReadonlyArray<MigrationRow>,
  throughId = BUILD_MIGRATION_HEAD,
) {
  const unknown = recorded.findLast(
    ({ id }) => id >= FIRST_V2_MIGRATION_ID && !manifestNames.has(id),
  );
  if (unknown) {
    return {
      reason: `This T3 Code build does not support database migration ${unknown.id}_${unknown.name}. Its latest migration is ${BUILD_MIGRATION_HEAD}. Start the build that wrote the database or update to a release that includes this migration.`,
    };
  }

  // Preview ids move before the migrator skips everything up to the highest recorded id.
  const repaired = repairedForkHistory(recorded);
  const history =
    throughId < FIRST_V2_MIGRATION_ID ? repaired : reconciledV2PreviewHistory(repaired);
  if (history === null) {
    return {
      reason:
        "Cannot upgrade V2 preview with unexpected later migrations. Start the build that wrote this database.",
    };
  }
  const latest = history.at(-1)?.id ?? 0;
  const names = new Map(history.map(({ id, name }) => [id, name]));
  for (const [id, name] of migrationManifest) {
    if (id < FIRST_V2_MIGRATION_ID || id > latest || id > throughId) continue;
    const actual = names.get(id);
    if (!isMigrationNameCompatible(id, name, actual)) {
      return {
        reason: `This database's migration history would skip ${id}_${name} (recorded: ${actual ?? "nothing"}). Start the build that wrote it, or report this migration history so an upgrade path can be added.`,
      };
    }
  }
  return { history, latest, preview: history !== repaired };
}

export const checkMigrations = Effect.fn("checkMigrations")(function* (throughId?: number) {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (tables.length === 0) return { latest: 0, preview: false };
  const recorded = yield* sql<MigrationRow>`
    SELECT migration_id AS id, name FROM effect_sql_migrations ORDER BY migration_id
  `;
  const result = checkMigrationHistory(recorded, throughId);
  if (result.reason !== undefined) {
    return yield* new Migrator.MigrationError({ kind: "BadState", message: result.reason });
  }
  const divergent = result.history.flatMap(({ id, name }) => {
    const expected = manifestNames.get(id);
    return expected !== undefined && isMigrationNameCompatible(id, expected, name)
      ? []
      : [`${id}:${name} (this build: ${expected ?? "unknown"})`];
  });
  if (divergent.length > 0) {
    yield* Effect.logWarning(
      "Database migration history diverges from this build; recorded migration ids are skipped, not reconciled by name.",
    ).pipe(Effect.annotateLogs({ divergent }));
  }
  return { latest: result.latest, preview: result.preview };
});

export const isDatabaseBusy = (cause: unknown) =>
  SqlError.isSqlError(cause) && cause.reason._tag === "LockTimeoutError";

// Closing a writer can checkpoint a WAL left by a crashed server, even without a single write.
export const checkDatabaseFile = Effect.fn("checkDatabaseFile")(function* (
  filename: string,
  options?: {
    readonly writerWorker?: boolean;
    readonly sqliteClientLayer?: typeof NodeSqliteClient.layer;
  },
) {
  const clientLayer = options?.sqliteClientLayer ?? NodeSqliteClient.layer;
  yield* checkMigrations().pipe(
    Effect.provide(
      clientLayer({
        ...(options?.writerWorker === undefined ? {} : { writerWorker: options.writerWorker }),
        filename,
        readonly: true,
      }),
    ),
  );
});

const run = Migrator.make({});

export interface RunMigrationsOptions {
  readonly toMigrationInclusive?: number | undefined;
}

export const runMigrations = Effect.fn("runMigrations")(function* ({
  toMigrationInclusive,
}: RunMigrationsOptions = {}) {
  const progress = yield* Effect.serviceOption(DatabaseMigrationProgress.DatabaseMigrationProgress);
  const initial = yield* checkMigrations(toMigrationInclusive);
  const hasPending =
    initial.preview || initial.latest < (toMigrationInclusive ?? BUILD_MIGRATION_HEAD);
  const includesV2 =
    toMigrationInclusive === undefined || toMigrationInclusive >= FIRST_V2_MIGRATION_ID;
  // The reconciles take the write lock; CLI startup must not contend with the server for a no-op.
  const reconcileFork = hasPending && includesV2;
  if (reconcileFork) {
    if (toMigrationInclusive === undefined) yield* reconcileUpstreamMigrationIds;
    yield* reconcileForkWorkflowMigration;
    yield* reconcileForkArtifactMigrations;
  }
  const { latest: latestRecordedId, preview } = reconcileFork
    ? yield* checkMigrations(toMigrationInclusive)
    : initial;
  // The desktop waits past its readiness budget until the finished line follows this one.
  if (preview || latestRecordedId < (toMigrationInclusive ?? BUILD_MIGRATION_HEAD)) {
    yield* Effect.log(DATABASE_MIGRATIONS_STARTED_MESSAGE);
  }
  const previewMigrations = preview ? yield* reconcileV2PreviewMigration() : [];
  const pending = migrationEntries.filter(
    ([id]) =>
      id > latestRecordedId && (toMigrationInclusive === undefined || id <= toMigrationInclusive),
  );
  // One transaction per migration: an index build on a large database can take minutes, and a
  // restart then resumes after the last finished migration instead of rolling all of them back.
  const executedMigrations: Array<readonly [id: number, name: string]> = [...previewMigrations];
  yield* Effect.gen(function* () {
    const prefetch =
      latestRecordedId > 0 &&
      pending.some(([id]) => id === 142 || id === 152 || id === 156 || id === 188)
        ? yield* migrationPrefetch()
        : undefined;
    for (const [index, [id, name]] of pending.entries()) {
      const step = {
        current: index + 1,
        total: pending.length,
        ...(LONG_MIGRATION_IDS.has(id) || (index === 0 && prefetch) ? { long: true } : {}),
      };
      if (Option.isSome(progress)) {
        yield* Ref.set(progress.value.current, step);
      }
      if (latestRecordedId > 0) {
        yield* Effect.log(formatDatabaseMigrationProgress(step)).pipe(
          Effect.annotateLogs({
            migration: `${id}_${name}`,
            progress: `${index + 1} of ${pending.length}`,
          }),
        );
      }
      if (index === 0 && prefetch) yield* prefetch;
      executedMigrations.push(...(yield* run({ loader: makeMigrationLoader(id) })));
    }
  }).pipe(
    Effect.scoped,
    Effect.ensuring(Option.isSome(progress) ? Ref.set(progress.value.current, null) : Effect.void),
  );
  const migrations = executedMigrations.map(([id, name]) => `${id}_${name}`);
  yield* migrations.length === 0
    ? Effect.logDebug("Database schema is current")
    : Effect.log(DATABASE_MIGRATIONS_FINISHED_MESSAGE).pipe(Effect.annotateLogs({ migrations }));

  return executedMigrations;
});
