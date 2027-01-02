import { NonNegativeInt } from "@t3tools/contracts/baseSchemas";
import {
  clampedPositiveInt,
  OrchestratorMcpBrowserHelpInput,
  OrchestratorMcpBrowserHelpResult,
  OrchestratorMcpFailure,
  OrchestratorMcpSignInInput,
  OrchestratorMcpSignInResult,
} from "@t3tools/contracts/orchestratorMcp";
import { PreviewListResult, PreviewTabId } from "@t3tools/contracts/preview";
import { PreviewAutomationError } from "@t3tools/contracts/previewAutomation";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as PreviewManager from "../../../preview/Manager.ts";
import * as LoginVault from "../../../secrets/LoginVault.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: Schema.Union([PreviewAutomationError, OrchestratorMcpFailure]),
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    PreviewManager.PreviewManager,
    PreviewAutomationBroker.PreviewAutomationBroker,
  ],
};
const PreviewListTool = Tool.make("t3_preview_list", {
  ...shared,
  description:
    "List this thread's preview tabs. Only `runtime:'server'` entries can be automated here. Others are in the user's local desktop app. Never pass a non-server `tabId` to a `preview_*` tool. Tell the user that tab is on their local desktop and this environment cannot reach it.",
  parameters: Schema.Struct({
    cursor: Schema.optional(NonNegativeInt),
    limit: Schema.optional(clampedPositiveInt(50)),
  }),
  success: Schema.Struct({
    ...PreviewListResult.fields,
    nextCursor: Schema.NullOr(NonNegativeInt),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const PreviewCloseTool = Tool.make("t3_preview_close", {
  ...shared,
  description:
    "Close one preview tab this thread owns. Use it on a tab you opened for your own check when you finish.",
  parameters: Schema.Struct({ tabId: PreviewTabId }),
  success: Schema.Struct({}),
})
  .annotate(Tool.Destructive, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const RequestBrowserHelpTool = Tool.make("request_browser_help", {
  ...shared,
  description:
    "Ask the user to finish something on a browser tab only they can do: SSO, a passkey, a 2FA code, a captcha, a payment. For a username and password use `sign_in`. Shows a card that opens the live tab on their device and returns once they are done. You cannot see the tab meanwhile. Never ask for a password or code in chat. If it returns `waiting`, end your turn: a message starts you again when they are done.",
  parameters: OrchestratorMcpBrowserHelpInput,
  success: OrchestratorMcpBrowserHelpResult,
  dependencies: [...shared.dependencies, OrchestratorMcpService.OrchestratorMcpService],
})
  .annotate(Tool.Title, "Hand the browser to the user")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
const SignInTool = Tool.make("sign_in", {
  ...shared,
  description:
    "Sign in on a `preview_*` tab that shows a login form. Uses the login the user saved for that site, else shows them a private card, types the login into the page and sends it. You never see it. Call it as soon as a page needs a login: never type one yourself, ask for one in chat or use `request_secret` for it. If that saved login holds its authenticator secret, the code that follows is filled in as well. Any other code or a captcha is handed to the user. If it returns `waiting`, end your turn: a message starts you again.",
  parameters: OrchestratorMcpSignInInput,
  success: OrchestratorMcpSignInResult,
  dependencies: [
    ...shared.dependencies,
    OrchestratorMcpService.OrchestratorMcpService,
    LoginVault.LoginVault,
  ],
})
  .annotate(Tool.Title, "Sign in to a site")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);
export const PreviewControlsToolkit = Toolkit.make(
  PreviewListTool,
  PreviewCloseTool,
  RequestBrowserHelpTool,
  SignInTool,
);
