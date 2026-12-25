// oxlint-disable t3code/no-mock-soup-in-tests -- fork test that predates the rule; stubs native modules with no in-memory equivalent.
import { describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  pickComposerMedia: vi.fn(async () => ({ attachments: [], error: null })),
}));

vi.mock("react", () => ({ useRef: (value: unknown) => ({ current: value }) }));
vi.mock("gt-react-native", async (importOriginal) => {
  const gt = await importOriginal<typeof import("gt-react-native")>();
  return { ...gt, useMessages: () => gt.mSource };
});
vi.mock("../components/ui/Dialog", () => ({ alert: vi.fn() }));
vi.mock("../lib/composerImages", () => ({
  pickComposerMedia: mocks.pickComposerMedia,
  pickComposerFiles: vi.fn(),
  convertPastedImagesToAttachments: vi.fn(),
  createPastedTextComposerAttachment: vi.fn(),
  removePersistedComposerAttachmentFile: vi.fn(),
}));
vi.mock("./use-composer-drafts", () => ({
  appendComposerDraftAttachments: vi.fn(async () => 0),
  captureComposerDraftInsertion: vi.fn(() => ({})),
  countComposerDraftAttachmentsAfterSelection: vi.fn(() => 0),
  getComposerDraftSnapshot: () => ({ text: "" }),
}));
vi.mock("./preferences", () => ({ loadResizeImageAttachments: async () => true }));
vi.mock("./queued-run-edit", () => ({ getQueuedRunEdit: () => null }));

import { useComposerAttachmentActions } from "./use-composer-attachment-actions";

describe("useComposerAttachmentActions", () => {
  it("forwards the camera source to the picker", async () => {
    const { onPickDraftMedia } = useComposerAttachmentActions({
      draftKey: "draft",
      serverConfig: null,
    });

    const camera = { captureMedia: async () => null };
    await onPickDraftMedia(camera);
    expect(mocks.pickComposerMedia).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: camera }),
    );

    await onPickDraftMedia("library");
    expect(mocks.pickComposerMedia).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: "library" }),
    );
  });
});
