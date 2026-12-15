import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Migrator from "effect/sql/Migrator";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";
import * as Option from "effect/Option";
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

import Migration0001 from "./Migrations/001_OrchestrationEvents.ts";
import Migration0002 from "./Migrations/002_OrchestrationCommandReceipts.ts";
import Migration0003 from "./Migrations/003_CheckpointDiffBlobs.ts";
import Migration0004 from "./Migrations/004_ProviderSessionRuntime.ts";
import Migration0005 from "./Migrations/005_Projections.ts";
import Migration0006 from "./Migrations/006_ProjectionThreadSessionRuntimeModeColumns.ts";
import Migration0007 from "./Migrations/007_ProjectionThreadMessageAttachments.ts";
import Migration0008 from "./Migrations/008_ProjectionThreadActivitySequence.ts";
import Migration0009 from "./Migrations/009_ProviderSessionRuntimeMode.ts";
import Migration0010 from "./Migrations/010_ProjectionThreadsRuntimeMode.ts";
import Migration0011 from "./Migrations/011_OrchestrationThreadCreatedRuntimeMode.ts";
import Migration0012 from "./Migrations/012_ProjectionThreadsInteractionMode.ts";
import Migration0013 from "./Migrations/013_ProjectionThreadProposedPlans.ts";
import Migration0014 from "./Migrations/014_ProjectionThreadProposedPlanImplementation.ts";
import Migration0015 from "./Migrations/015_ProjectionTurnsSourceProposedPlan.ts";
import Migration0016 from "./Migrations/016_CanonicalizeModelSelections.ts";
import Migration0017 from "./Migrations/017_ProjectionThreadsArchivedAt.ts";
import Migration0018 from "./Migrations/018_ProjectionThreadsArchivedAtIndex.ts";
import Migration0019 from "./Migrations/019_ProjectionSnapshotLookupIndexes.ts";
import Migration0020 from "./Migrations/020_AuthAccessManagement.ts";
import Migration0021 from "./Migrations/021_AuthSessionClientMetadata.ts";
import Migration0022 from "./Migrations/022_AuthSessionLastConnectedAt.ts";
import Migration0023 from "./Migrations/023_ProjectionThreadShellSummary.ts";
import Migration0024 from "./Migrations/024_BackfillProjectionThreadShellSummary.ts";
import Migration0025 from "./Migrations/025_CleanupInvalidProjectionPendingApprovals.ts";
import Migration0026 from "./Migrations/026_CanonicalizeModelSelectionOptions.ts";
import Migration0027 from "./Migrations/027_ProviderSessionRuntimeInstanceId.ts";
import Migration0028 from "./Migrations/028_ProjectionThreadSessionInstanceId.ts";
import Migration0029 from "./Migrations/029_ProjectionThreadDetailOrderingIndexes.ts";
import Migration0030 from "./Migrations/030_ProjectionThreadShellArchiveIndexes.ts";
import Migration0031 from "./Migrations/031_AuthAuthorizationScopes.ts";
import Migration0032 from "./Migrations/032_AuthPairingProofKeyThumbprint.ts";
import Migration0033 from "./Migrations/033_ProjectionThreadsSettled.ts";
import Migration0034 from "./Migrations/034_ProjectionThreadsSnoozed.ts";
import Migration0035 from "./Migrations/035_ProjectionThreadTitleRegeneration.ts";
import Migration0036 from "./Migrations/036_ProjectionThreadsPinned.ts";
import Migration0037 from "./Migrations/037_ProjectionTurnsKeysetIndex.ts";
import Migration0038 from "./Migrations/038_ProjectionThreadsPinOrderKey.ts";
import Migration0039 from "./Migrations/039_ProjectionProjectsDefaultThreadEnvMode.ts";
import Migration0040 from "./Migrations/040_ProjectionProjectFaviconPath.ts";
import Migration0041 from "./Migrations/041_AuthSessionClientConnection.ts";
import Migration0042 from "./Migrations/042_ProjectionThreadLinkedPullRequest.ts";
import Migration0043 from "./Migrations/043_ProjectionThreadsUnsettledAt.ts";
import Migration0044 from "./Migrations/044_ClearAutomaticProjectModelDefaults.ts";
import Migration0045 from "./Migrations/045_ProjectionProjectsAutoPull.ts";
import Migration0046 from "./Migrations/046_RepairAutomaticSettlementTimestamps.ts";
import Migration0047 from "./Migrations/047_ProjectionProjectIcon.ts";
import Migration0048 from "./Migrations/048_ProjectionThreadBranchPullRequest.ts";
import Migration0049 from "./Migrations/049_ProjectionThreadsActiveOrderKey.ts";
import Migration0050 from "./Migrations/050_ProjectionThreadPullRequests.ts";
import Migration0051 from "./Migrations/051_ProjectionThreadMessageContext.ts";
import Migration0052 from "./Migrations/052_ProjectionThreadTitleState.ts";
import Migration0053 from "./Migrations/053_PullRequestFilesViewed.ts";
import Migration0054 from "./Migrations/054_ProjectionThreadsAutoSettleDisabledAt.ts";
import Migration0055 from "./Migrations/055_OrchestrationV2.ts";
import Migration0056 from "./Migrations/056_RemoveRedundantProjectionIndexes.ts";
import Migration0057 from "./Migrations/057_ScheduledTaskWebhooks.ts";
import Migration0058 from "./Migrations/058_WebhookRelayDeliveries.ts";
import Migration0059 from "./Migrations/059_McpAppModelContext.ts";
import Migration0060 from "./Migrations/060_ThreadSnapshotWindowIndexes.ts";
import Migration0061 from "./Migrations/061_PullRequestReviewGuides.ts";
import Migration0062 from "./Migrations/062_ThreadFailureLookupIndex.ts";
import Migration0063DropUnusedV1Projections from "./Migrations/063_DropUnusedV1Projections.ts";
import Migration0064Workflows from "./Migrations/063_Workflows.ts";
import Migration0065DropUnusedV1Projections from "./Migrations/063_DropUnusedV1Projections.ts";
import Migration0066CanonicalizeThreadPullRequestLinks from "./Migrations/064_CanonicalizeThreadPullRequestLinks.ts";
import Migration0067CodexUsageNativeTurnIndex from "./Migrations/065_CodexUsageNativeTurnIndex.ts";
import Migration0068RepairClientSettlementTimestamps from "./Migrations/066_RepairClientSettlementTimestamps.ts";
import Migration0069WebhookDedupeSource from "./Migrations/067_WebhookDedupe.ts";

const Migration0069WebhookDedupe: typeof Migration0068RepairClientSettlementTimestamps =
  Migration0069WebhookDedupeSource;
import Migration0071EnsureThreadArtifacts from "./Migrations/071_EnsureThreadArtifacts.ts";
import Migration0070ShellStopRequestIndexSource from "./Migrations/068_ShellStopRequestIndex.ts";

const Migration0070ShellStopRequestIndex: typeof Migration0068RepairClientSettlementTimestamps =
  Migration0070ShellStopRequestIndexSource;
import Migration0072ThreadMessageSearch from "./Migrations/069_ThreadMessageSearch.ts";
import Migration0073PeerLinks from "./Migrations/070_PeerLinks.ts";
import Migration0074PeerLinkFence from "./Migrations/071_PeerLinkFence.ts";
import Migration0075WaitingLinkRequestIndex from "./Migrations/072_WaitingLinkRequestIndex.ts";
import Migration0076ActiveTurnItemIndexes from "./Migrations/073_ActiveTurnItemIndexes.ts";
import Migration0077ExcludeAttachmentPlaceholdersFromSearch from "./Migrations/074_ExcludeAttachmentPlaceholdersFromSearch.ts";
import Migration0078SubagentDeliveryState from "./Migrations/075_SubagentDeliveryState.ts";
import Migration0079ProjectionProjectsPinArchive from "./Migrations/076_ProjectionProjectsPinArchive.ts";
import Migration0077 from "./Migrations/077_RepairBooleanSettledOverride.ts";
import Migration0078 from "./Migrations/078_DropOrchestrationEventCorrelationIndex.ts";
import Migration0079 from "./Migrations/079_DelegatedRecoveryIndexes.ts";
import Migration0080 from "./Migrations/080_ScheduledTaskThreadMode.ts";
import Migration0081 from "./Migrations/081_ProjectionMessageSearchText.ts";
import Migration0082 from "./Migrations/082_TurnItemConversationIndex.ts";
import Migration0083 from "./Migrations/083_CommandReadIndexes.ts";
import Migration0084 from "./Migrations/084_LastExecutedRunIndex.ts";
import Migration0085 from "./Migrations/085_TurnItemCounts.ts";
import Migration0086 from "./Migrations/086_QueuedTurnInputIndex.ts";
import Migration0087 from "./Migrations/087_ProjectionProjectsCustomTitle.ts";
import Migration0088 from "./Migrations/088_TurnItemTypeStatusIndex.ts";
import Migration0089 from "./Migrations/089_ShellThreadReadIndexes.ts";
import Migration0090 from "./Migrations/090_AuthConnectDevices.ts";
import Migration0091 from "./Migrations/091_AuthConnectDeniedRequests.ts";
import Migration0092 from "./Migrations/092_QueuedTurnInputIndexJsonValid.ts";
import Migration0093 from "./Migrations/093_ProviderTurnAttemptIndex.ts";
import Migration0094 from "./Migrations/094_TurnItemMessageOrdinalIndex.ts";
import Migration0095 from "./Migrations/095_TurnItemInlineWorkOutput.ts";
import Migration0096 from "./Migrations/096_RepairStaleTitleRegeneration.ts";
import Migration0097 from "./Migrations/097_IssueTrackerBindings.ts";
import Migration0098 from "./Migrations/098_ActiveShellIndexIndexes.ts";
import Migration0099 from "./Migrations/099_BackgroundRecoveryIndexes.ts";
import Migration0100 from "./Migrations/100_TurnStartReadIndexes.ts";
import Migration0101 from "./Migrations/101_DelegatedTaskReadIndexes.ts";
import Migration0102 from "./Migrations/102_ThreadItemCounts.ts";
import Migration0103 from "./Migrations/103_IssueTrackerAdditionalScopes.ts";
import Migration0104 from "./Migrations/104_ProjectionProjectsTrackedFolders.ts";
import Migration0105 from "./Migrations/105_TaskFolders.ts";
import Migration0106 from "./Migrations/106_WorktreePathKeyIndex.ts";
import Migration0107 from "./Migrations/107_DeferredSlashCommandIndex.ts";
import Migration0108 from "./Migrations/108_AgentFeedback.ts";
import Migration0109 from "./Migrations/109_IssueTrackerAccounts.ts";
import Migration0110 from "./Migrations/110_Workflows.ts";
import Migration0111 from "./Migrations/111_SupersededRunAttemptIndex.ts";
import Migration0112 from "./Migrations/112_LayoutCommandApprovals.ts";
import Migration0113 from "./Migrations/113_WorkflowSkippedRuns.ts";
import Migration0114 from "./Migrations/114_WorkflowRunIndexes.ts";
import Migration0115 from "./Migrations/115_WorkflowRunTags.ts";
import Migration0116 from "./Migrations/116_ForkHistoryMembership.ts";
import Migration0117 from "./Migrations/117_WorkflowMailSender.ts";
import Migration0118 from "./Migrations/118_WorkflowPools.ts";
import Migration0119 from "./Migrations/119_WorkflowRunSubject.ts";
import Migration0120 from "./Migrations/120_PeerLinkReachabilityErrors.ts";
import Migration0121 from "./Migrations/121_AgentFeedbackErrorCode.ts";
import Migration0122 from "./Migrations/122_WorkflowOpenedRunReceipts.ts";
import Migration0123 from "./Migrations/123_WorkflowRunTagIndex.ts";
import Migration0124 from "./Migrations/124_PullRequestThreadIndex.ts";
import Migration0125 from "./Migrations/125_WorkflowRunReferenceLookup.ts";
import Migration0126 from "./Migrations/126_ScheduledTaskPendingOutcome.ts";
import Migration0127 from "./Migrations/127_ScheduledRunPromptIndex.ts";
import Migration0128 from "./Migrations/128_RunRestartContinuationIndex.ts";
import Migration0129 from "./Migrations/129_PendingSettleScripts.ts";
import Migration0130 from "./Migrations/130_CleanMessageSearchIndex.ts";
import Migration0131 from "./Migrations/131_WorkflowRunResultPreviews.ts";
import Migration0132 from "./Migrations/132_DropCommandReceiptSequenceIndex.ts";
import Migration0133 from "./Migrations/133_StripStoredToolOutputImageBytes.ts";
import Migration0134 from "./Migrations/134_RefreshLinkLabelSearchText.ts";
import Migration0135 from "./Migrations/135_ScheduledTaskGateScript.ts";
import Migration0136 from "./Migrations/136_DropUnusedNodeAndTurnItemIndexes.ts";
import Migration0137 from "./Migrations/137_EffectClaimIndex.ts";
import Migration0138 from "./Migrations/138_ActiveShellIndexDelegatedFrom.ts";
import Migration0139 from "./Migrations/139_TurnItemFoldPlanningIndexes.ts";
import Migration0140 from "./Migrations/140_LimitRecoveryWakeIndex.ts";
import Migration0141 from "./Migrations/141_PendingHandoffIndex.ts";
import Migration0142 from "./Migrations/142_ThreadWorktreeLookupIndex.ts";
import Migration0143 from "./Migrations/143_IssueThreadIndex.ts";
import Migration0144 from "./Migrations/144_ScheduledTaskSendMode.ts";
import Migration0145 from "./Migrations/145_SubagentResultTransferIndex.ts";
import Migration0146 from "./Migrations/146_EffectOutboxPruneIndex.ts";
import Migration0147 from "./Migrations/147_WorkflowStepThreadIndex.ts";

const migrationEntries = [
  [1, "OrchestrationEvents", Migration0001],
  [2, "OrchestrationCommandReceipts", Migration0002],
  [3, "CheckpointDiffBlobs", Migration0003],
  [4, "ProviderSessionRuntime", Migration0004],
  [5, "Projections", Migration0005],
  [6, "ProjectionThreadSessionRuntimeModeColumns", Migration0006],
  [7, "ProjectionThreadMessageAttachments", Migration0007],
  [8, "ProjectionThreadActivitySequence", Migration0008],
  [9, "ProviderSessionRuntimeMode", Migration0009],
  [10, "ProjectionThreadsRuntimeMode", Migration0010],
  [11, "OrchestrationThreadCreatedRuntimeMode", Migration0011],
  [12, "ProjectionThreadsInteractionMode", Migration0012],
  [13, "ProjectionThreadProposedPlans", Migration0013],
  [14, "ProjectionThreadProposedPlanImplementation", Migration0014],
  [15, "ProjectionTurnsSourceProposedPlan", Migration0015],
  [16, "CanonicalizeModelSelections", Migration0016],
  [17, "ProjectionThreadsArchivedAt", Migration0017],
  [18, "ProjectionThreadsArchivedAtIndex", Migration0018],
  [19, "ProjectionSnapshotLookupIndexes", Migration0019],
  [20, "AuthAccessManagement", Migration0020],
  [21, "AuthSessionClientMetadata", Migration0021],
  [22, "AuthSessionLastConnectedAt", Migration0022],
  [23, "ProjectionThreadShellSummary", Migration0023],
  [24, "BackfillProjectionThreadShellSummary", Migration0024],
  [25, "CleanupInvalidProjectionPendingApprovals", Migration0025],
  [26, "CanonicalizeModelSelectionOptions", Migration0026],
  [27, "ProviderSessionRuntimeInstanceId", Migration0027],
  [28, "ProjectionThreadSessionInstanceId", Migration0028],
  [29, "ProjectionThreadDetailOrderingIndexes", Migration0029],
  [30, "ProjectionThreadShellArchiveIndexes", Migration0030],
  [31, "AuthAuthorizationScopes", Migration0031],
  [32, "AuthPairingProofKeyThumbprint", Migration0032],
  [33, "ProjectionThreadsSettled", Migration0033],
  [34, "ProjectionThreadsSnoozed", Migration0034],
  [35, "ProjectionThreadTitleRegeneration", Migration0035],
  [36, "ProjectionThreadsPinned", Migration0036],
  [37, "ProjectionTurnsKeysetIndex", Migration0037],
  [38, "ProjectionThreadsPinOrderKey", Migration0038],
  [39, "ProjectionProjectsDefaultThreadEnvMode", Migration0039],
  [40, "ProjectionProjectFaviconPath", Migration0040],
  [41, "AuthSessionClientConnection", Migration0041],
  [42, "ProjectionThreadLinkedPullRequest", Migration0042],
  [43, "ProjectionThreadsUnsettledAt", Migration0043],
  [44, "ClearAutomaticProjectModelDefaults", Migration0044],
  [45, "ProjectionProjectsAutoPull", Migration0045],
  [46, "RepairAutomaticSettlementTimestamps", Migration0046],
  [47, "ProjectionProjectIcon", Migration0047],
  [48, "ProjectionThreadBranchPullRequest", Migration0048],
  [49, "ProjectionThreadsActiveOrderKey", Migration0049],
  [50, "ProjectionThreadPullRequests", Migration0050],
  [51, "ProjectionThreadMessageContext", Migration0051],
  [52, "ProjectionThreadTitleState", Migration0052],
  [53, "PullRequestFilesViewed", Migration0053],
  [54, "ProjectionThreadsAutoSettleDisabledAt", Migration0054],
  // Preserve this migration's schema. Future V2 schema changes need new migrations.
  [55, "OrchestrationV2", Migration0055],
  [56, "RemoveRedundantProjectionIndexes", Migration0056],
  [57, "ScheduledTaskWebhooks", Migration0057],
  [58, "WebhookRelayDeliveries", Migration0058],
  [59, "McpAppModelContext", Migration0059],
  [60, "ThreadSnapshotWindowIndexes", Migration0060],
  [61, "PullRequestReviewGuides", Migration0061],
  [62, "ThreadFailureLookupIndex", Migration0062],
  // Preserve both branches' released migration histories after their shared id 63.
  [63, "DropUnusedV1Projections", Migration0063DropUnusedV1Projections],
  [64, "Workflows", Migration0064Workflows],
  [65, "DropUnusedV1ProjectionsAfterForkWorkflows", Migration0065DropUnusedV1Projections],
  [66, "CanonicalizeThreadPullRequestLinks", Migration0066CanonicalizeThreadPullRequestLinks],
  [67, "CodexUsageNativeTurnIndex", Migration0067CodexUsageNativeTurnIndex],
  [68, "RepairClientSettlementTimestamps", Migration0068RepairClientSettlementTimestamps],
  [69, "WebhookDedupe", Migration0069WebhookDedupe],
  [70, "ShellStopRequestIndex", Migration0070ShellStopRequestIndex],
  [71, "EnsureThreadArtifacts", Migration0071EnsureThreadArtifacts],
  [72, "ThreadMessageSearch", Migration0072ThreadMessageSearch],
  [73, "PeerLinks", Migration0073PeerLinks],
  [74, "PeerLinkFence", Migration0074PeerLinkFence],
  [75, "WaitingLinkRequestIndex", Migration0075WaitingLinkRequestIndex],
  [76, "ActiveTurnItemIndexes", Migration0076ActiveTurnItemIndexes],
  [
    77,
    "ExcludeAttachmentPlaceholdersFromSearch",
    Migration0077ExcludeAttachmentPlaceholdersFromSearch,
  ],
  [78, "SubagentDeliveryState", Migration0078SubagentDeliveryState],
  [79, "ProjectionProjectsPinArchive", Migration0079ProjectionProjectsPinArchive],
  [80, "RepairBooleanSettledOverride", Migration0077],
  [81, "DropOrchestrationEventCorrelationIndex", Migration0078],
  [82, "DelegatedRecoveryIndexes", Migration0079],
  [83, "ScheduledTaskThreadMode", Migration0080],
  [84, "ProjectionMessageSearchText", Migration0081],
  [85, "TurnItemConversationIndex", Migration0082],
  [86, "CommandReadIndexes", Migration0083],
  [87, "LastExecutedRunIndex", Migration0084],
  [88, "TurnItemCounts", Migration0085],
  [89, "QueuedTurnInputIndex", Migration0086],
  [90, "ProjectionProjectsCustomTitle", Migration0087],
  [91, "TurnItemTypeStatusIndex", Migration0088],
  [92, "ShellThreadReadIndexes", Migration0089],
  [93, "AuthConnectDevices", Migration0090],
  [94, "AuthConnectDeniedRequests", Migration0091],
  [95, "QueuedTurnInputIndexJsonValid", Migration0092],
  [96, "ProviderTurnAttemptIndex", Migration0093],
  [97, "TurnItemMessageOrdinalIndex", Migration0094],
  [98, "TurnItemInlineWorkOutput", Migration0095],
  [99, "RepairStaleTitleRegeneration", Migration0096],
  [100, "IssueTrackerBindings", Migration0097],
  [101, "ActiveShellIndexIndexes", Migration0098],
  [102, "BackgroundRecoveryIndexes", Migration0099],
  [103, "TurnStartReadIndexes", Migration0100],
  [104, "DelegatedTaskReadIndexes", Migration0101],
  [105, "ThreadItemCounts", Migration0102],
  [106, "IssueTrackerAdditionalScopes", Migration0103],
  [107, "ProjectionProjectsTrackedFolders", Migration0104],
  [108, "TaskFolders", Migration0105],
  [109, "WorktreePathKeyIndex", Migration0106],
  [110, "DeferredSlashCommandIndex", Migration0107],
  [111, "AgentFeedback", Migration0108],
  [112, "IssueTrackerAccounts", Migration0109],
  [113, "Workflows", Migration0110],
  [114, "SupersededRunAttemptIndex", Migration0111],
  [115, "LayoutCommandApprovals", Migration0112],
  [116, "WorkflowSkippedRuns", Migration0113],
  [117, "WorkflowRunIndexes", Migration0114],
  [118, "WorkflowRunTags", Migration0115],
  [119, "ForkHistoryMembership", Migration0116],
  [120, "WorkflowMailSender", Migration0117],
  [121, "WorkflowPools", Migration0118],
  [122, "WorkflowRunSubject", Migration0119],
  [123, "PeerLinkReachabilityErrors", Migration0120],
  [124, "AgentFeedbackErrorCode", Migration0121],
  [125, "WorkflowOpenedRunReceipts", Migration0122],
  [126, "WorkflowRunTagIndex", Migration0123],
  [127, "PullRequestThreadIndex", Migration0124],
  [128, "WorkflowRunReferenceLookup", Migration0125],
  [129, "ScheduledTaskPendingOutcome", Migration0126],
  [130, "ScheduledRunPromptIndex", Migration0127],
  [131, "RunRestartContinuationIndex", Migration0128],
  [132, "PendingSettleScripts", Migration0129],
  [133, "CleanMessageSearchIndex", Migration0130],
  [134, "WorkflowRunResultPreviews", Migration0131],
  [135, "DropCommandReceiptSequenceIndex", Migration0132],
  [136, "StripStoredToolOutputImageBytes", Migration0133],
  [137, "RefreshLinkLabelSearchText", Migration0134],
  [138, "ScheduledTaskGateScript", Migration0135],
  [139, "DropUnusedNodeAndTurnItemIndexes", Migration0136],
  [140, "EffectClaimIndex", Migration0137],
  [141, "ActiveShellIndexDelegatedFrom", Migration0138],
  [142, "TurnItemFoldPlanningIndexes", Migration0139],
  [143, "LimitRecoveryWakeIndex", Migration0140],
  [144, "PendingHandoffIndex", Migration0141],
  [145, "ThreadWorktreeLookupIndex", Migration0142],
  [146, "IssueThreadIndex", Migration0143],
  [147, "ScheduledTaskSendMode", Migration0144],
  [148, "SubagentResultTransferIndex", Migration0145],
  [149, "EffectOutboxPruneIndex", Migration0146],
  [150, "WorkflowStepThreadIndex", Migration0147],
] as const;

export const migrationManifest = migrationEntries.map(([id, name]) => [id, name] as const);

// Each of these scans or rewrites every turn item, event, or message: 142 took 38s on a 10 GB
// database while the rest took milliseconds. Startup screens warn before these, so tag new ones.
// Fork ids: upstream's list mapped through forkIdForUpstream.
const LONG_MIGRATION_IDS: ReadonlySet<number> = new Set([
  60, 62, 66, 68, 70, 72, 75, 76, 84, 85, 88, 89, 91, 95, 97, 98, 102, 133, 136, 137, 142,
]);

const makeMigrationLoader = (throughId?: number) =>
  Migrator.fromRecord(
    Object.fromEntries(
      migrationEntries
        .filter(([id]) => throughId === undefined || id <= throughId)
        .map(([id, name, migration]) => [`${id}_${name}`, migration]),
    ),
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

// Earlier fork builds assigned workflows ids that upstream later used for other tables.
// Repair only these known collisions before the general migration-history guard runs.
const reconcileForkWorkflowMigration = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`SELECT name FROM sqlite_master
    WHERE type = 'table' AND name IN ('effect_sql_migrations', 'workflows', 'workflow_commands')`;
  if (tables.length !== 3) return;
  const collisions = yield* sql<{ migration_id: number }>`SELECT migration_id
    FROM effect_sql_migrations WHERE name = 'Workflows' AND migration_id IN (61, 62)`;
  if (collisions.length === 0) return;
  yield* sql.withTransaction(
    Effect.gen(function* () {
      for (const row of collisions) {
        if (row.migration_id === 61) {
          yield* Migration0061;
          yield* sql`UPDATE effect_sql_migrations SET name = 'PullRequestReviewGuides'
          WHERE migration_id = 61 AND name = 'Workflows'`;
        } else {
          const indexes = yield* sql`SELECT name FROM sqlite_master WHERE type = 'index'
          AND name = 'orchestration_v2_projection_turn_items_failed_error_idx'`;
          if (indexes.length === 0) yield* Migration0062;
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
        if (indexes.length === 0) yield* Migration0062;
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
      if (needsArtifactMigration) yield* Migration0071EnsureThreadArtifacts;
      if (!rows.some((row) => row.migration_id === 64 && row.name === "Workflows")) {
        yield* Migration0064Workflows;
      }
      if (
        !rows.some(
          (row) =>
            row.migration_id === 65 && row.name === "DropUnusedV1ProjectionsAfterForkWorkflows",
        )
      ) {
        yield* Migration0065DropUnusedV1Projections;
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
  const history =
    throughId < FIRST_V2_MIGRATION_ID ? recorded : reconciledV2PreviewHistory(recorded);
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
  return { history, latest, preview: history !== recorded };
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
    for (const [index, [id, name]] of pending.entries()) {
      const step = {
        current: index + 1,
        total: pending.length,
        ...(LONG_MIGRATION_IDS.has(id) ? { long: true } : {}),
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
      executedMigrations.push(...(yield* run({ loader: makeMigrationLoader(id) })));
    }
  }).pipe(
    Effect.ensuring(Option.isSome(progress) ? Ref.set(progress.value.current, null) : Effect.void),
  );
  const migrations = executedMigrations.map(([id, name]) => `${id}_${name}`);
  yield* migrations.length === 0
    ? Effect.logDebug("Database schema is current")
    : Effect.log(DATABASE_MIGRATIONS_FINISHED_MESSAGE).pipe(Effect.annotateLogs({ migrations }));

  return executedMigrations;
});
