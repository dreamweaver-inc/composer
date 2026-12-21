import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ProjectId, WS_METHODS } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The draft route loads ChatView lazily; importing it here keeps its first transform out of the test's timeout.
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  installFakeEnvironment,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

// The socket is the only fake layer.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

it("choosing No project from the draft strip returns focus to the trigger", async () => {
  const scratchProjectId = ProjectId.make("project-scratch");
  using _environment = installFakeEnvironment([], {
    extraProjects: [{ id: scratchProjectId, title: "scratch" }],
    scratchWorkspaceRoot: "/workspace/scratch",
  });
  using _scratchRpc = answerRpc(WS_METHODS.projectsEnsureScratch, () =>
    Effect.succeed({ projectId: scratchProjectId }),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });

  const emptyDraft = DraftId.make("draft-scratch-focus-empty");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), emptyDraft);

  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${emptyDraft}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });

  await expect.element(page.getByRole("heading", { name: /Time to Goon/ })).toBeVisible();
  const picker = page.getByRole("combobox", { name: "render" });
  await expect.element(picker).toBeVisible();
  expect(picker.element().closest('[data-slot="composer-context-strip"]')).not.toBeNull();
  picker.element().focus();
  await userEvent.keyboard("{Enter}");
  await page.getByRole("option", { name: "No project" }).click();
  await vi.waitFor(() => {
    const trigger = document.querySelector<HTMLElement>("[data-draft-project-trigger]");
    expect(trigger?.textContent).toBe("No project");
    expect(document.activeElement).toBe(trigger);
  });
  await expect.element(page.getByRole("combobox", { name: "No project" })).toHaveFocus();
});

it("lays a right-to-left project name out right to left in the project tooltip", async () => {
  const rtlProjectId = ProjectId.make("project-rtl");
  const projectTitle = "مشروع لوحة التحكم الرئيسية (النسخة 2)";
  using _environment = installFakeEnvironment([], {
    extraProjects: [{ id: rtlProjectId, title: projectTitle }],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });

  const draftId = DraftId.make("draft-rtl-project-tooltip");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, rtlProjectId), draftId);

  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  const trigger = page.getByRole("combobox", { name: projectTitle });
  await expect.element(trigger).toBeVisible();
  await trigger.hover();

  const tooltip = page.getByText(projectTitle, { exact: true }).last();
  await vi.waitFor(() => {
    expect(tooltip.element().closest("[data-slot='tooltip-popup']")).not.toBeNull();
  });
  expect(tooltip.element().closest("[dir]")?.getAttribute("dir")).toBe("rtl");
});
