// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AidtCloudAuthorizationBinding } from "@repo/contracts/aidt-cloud-policy";
import {
  createDefaultPolicyForPreset,
  type ModelRoutingPolicy,
} from "@repo/contracts/runtime-execution";
import {
  AidtCloudModelSelector,
  type AidtCloudSelectionConfirmation,
} from "@/features/aidt/components/aidt-cloud-model-selector";
import { DEFAULT_AIDT_CLOUD_MODELS } from "@/features/aidt/components/aidt-studio-frame";

const SYNTHETIC_CLOUD_MODELS = [
  { id: "claude-sonnet-4", label: "Claude Sonnet 4", provider: "Anthropic" },
  { id: "qwen-max", label: "Qwen Max", provider: "Alibaba Cloud" },
] as const;

const ACTOR_USER_ID = "user-synthetic-ui-001";

const CLAUDE_BINDING = {
  userId: ACTOR_USER_ID,
  modelId: "claude-sonnet-4",
  provider: "Anthropic",
} as const;

const QWEN_BINDING = {
  userId: ACTOR_USER_ID,
  modelId: "qwen-max",
  provider: "Alibaba Cloud",
} as const;

afterEach(() => {
  cleanup();
});

describe("AidtCloudModelSelector (hardened B-01..B-05)", () => {
  it("B-01: defaults to local across all 4 presets with zero silent cloud calls on mount", () => {
    for (const preset of [
      "local-only",
      "hybrid-cn",
      "hybrid-flagship",
      "custom",
    ] as const) {
      const onConfirmCloudSelection = vi.fn();
      const { unmount } = render(
        <AidtCloudModelSelector
          policy={createDefaultPolicyForPreset(preset)}
          slotId="chat.fast"
          availableCloudModels={SYNTHETIC_CLOUD_MODELS}
          actorUserId={ACTOR_USER_ID}
          authorizationBinding={CLAUDE_BINDING}
          cloudAuthorized={true}
          hasLocalAttachment={false}
          isSensitiveDoc={false}
          monthlyBudgetLimitUsd={50}
          monthlyBudgetRemainingUsd={25}
          onConfirmCloudSelection={onConfirmCloudSelection}
        />,
      );

      expect(
        screen.getByTestId("aidt-visibility-badge").getAttribute(
          "data-visibility-badge",
        ),
      ).toBe("local-default");
      expect(onConfirmCloudSelection).not.toHaveBeenCalled();
      expect(
        (
          screen.getByRole("button", {
            name: "确认使用云端模型",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      unmount();
    }
  });

  it("Preset A (local-only): fails closed without consent, then allows authorized & bound explicit cloud override with auditFlags", () => {
    const policy = createDefaultPolicyForPreset("local-only");
    const onConfirmCloudSelection = vi.fn();
    const onSelectLocalDefault = vi.fn();

    render(
      <AidtCloudModelSelector
        policy={policy}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={CLAUDE_BINDING}
        cloudAuthorized={true}
        hasLocalAttachment={false}
        isSensitiveDoc={false}
        monthlyBudgetLimitUsd={50}
        monthlyBudgetRemainingUsd={25}
        onConfirmCloudSelection={onConfirmCloudSelection}
        onSelectLocalDefault={onSelectLocalDefault}
      />,
    );

    const badge = screen.getByTestId("aidt-visibility-badge");
    const confirmButton = screen.getByRole("button", {
      name: "确认使用云端模型",
    }) as HTMLButtonElement;

    fireEvent.change(screen.getByLabelText("选择 AIDT 模型"), {
      target: { value: "claude-sonnet-4" },
    });

    expect(confirmButton.disabled).toBe(true);
    expect(badge.getAttribute("data-visibility-badge")).toBe(
      "blocked-fail-closed",
    );
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("PRESET_A_EXPLICIT_CONSENT_REQUIRED");

    fireEvent.click(
      screen.getByLabelText(
        "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型",
      ),
    );

    expect(confirmButton.disabled).toBe(false);
    expect(badge.getAttribute("data-visibility-badge")).toBe(
      "explicit-cloud-overriding-preset-a",
    );
    expect(badge.textContent).toBe("已显式授权云端（覆盖策略 A 本地默认）");

    fireEvent.click(confirmButton);
    expect(onConfirmCloudSelection).toHaveBeenCalledTimes(1);
    const payload = onConfirmCloudSelection.mock.calls[0]?.[0];
    expect(payload.modelId).toBe("claude-sonnet-4");
    expect(payload.provider).toBe("Anthropic");
    expect(payload.authorizationBinding).toEqual(CLAUDE_BINDING);
    expect(payload.decision.auditFlags.overridesPresetALocalOnly).toBe(true);
    expect(payload.decision.auditFlags.silentFallbackUsed).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "切回本地默认" }));
    expect(onSelectLocalDefault).toHaveBeenCalledTimes(1);
    expect(badge.getAttribute("data-visibility-badge")).toBe("local-default");
  });

  it("B-02 negative: requireCloudAuthorization=false with cloudAuthorized=false still stays fail-closed", () => {
    const base = createDefaultPolicyForPreset("hybrid-cn");
    const laxPolicy: ModelRoutingPolicy = {
      ...base,
      fallbackRules: {
        ...base.fallbackRules,
        requireCloudAuthorization: false,
      },
    };
    const onConfirmCloudSelection = vi.fn();

    render(
      <AidtCloudModelSelector
        policy={laxPolicy}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={QWEN_BINDING}
        cloudAuthorized={false}
        hasLocalAttachment={false}
        isSensitiveDoc={false}
        onConfirmCloudSelection={onConfirmCloudSelection}
      />,
    );

    fireEvent.change(screen.getByLabelText("选择 AIDT 模型"), {
      target: { value: "qwen-max" },
    });
    fireEvent.click(
      screen.getByLabelText(
        "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型",
      ),
    );

    const confirmButton = screen.getByRole("button", {
      name: "确认使用云端模型",
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("CLOUD_AUTH_REQUIRED");
    expect(onConfirmCloudSelection).not.toHaveBeenCalled();
  });

  it("B-02 negative: byok.endpoint configured without apiKeyConfigured=true stays fail-closed", () => {
    const base = createDefaultPolicyForPreset("hybrid-flagship");
    const endpointOnlyByok: ModelRoutingPolicy = {
      ...base,
      byok: {
        enabled: true,
        provider: "openai",
        endpoint: "https://proxy.synthetic.example/v1",
        model: "gpt-4o",
        apiKeyConfigured: false,
        apiKeyMasked: null,
      },
    };
    const onConfirmCloudSelection = vi.fn();

    render(
      <AidtCloudModelSelector
        policy={endpointOnlyByok}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={CLAUDE_BINDING}
        cloudAuthorized={false}
        hasLocalAttachment={false}
        isSensitiveDoc={false}
        onConfirmCloudSelection={onConfirmCloudSelection}
      />,
    );

    fireEvent.change(screen.getByLabelText("选择 AIDT 模型"), {
      target: { value: "claude-sonnet-4" },
    });
    fireEvent.click(
      screen.getByLabelText(
        "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型",
      ),
    );

    expect(
      (
        screen.getByRole("button", {
          name: "确认使用云端模型",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("CLOUD_AUTH_REQUIRED");
    expect(onConfirmCloudSelection).not.toHaveBeenCalled();
  });

  it("B-03: Preset B cloud slot requires explicit consent and rejects missing or mismatched authorizationBinding", () => {
    const presetB = createDefaultPolicyForPreset("hybrid-cn");
    const onConfirm = vi.fn();

    // Missing binding fails closed
    const { rerender } = render(
      <AidtCloudModelSelector
        policy={presetB}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={undefined}
        cloudAuthorized={true}
        hasLocalAttachment={false}
        isSensitiveDoc={false}
        onConfirmCloudSelection={onConfirm}
      />,
    );

    fireEvent.change(screen.getByLabelText("选择 AIDT 模型"), {
      target: { value: "qwen-max" },
    });
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("EXPLICIT_CONSENT_REQUIRED");

    fireEvent.click(
      screen.getByLabelText(
        "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型",
      ),
    );
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("AUTHORIZATION_BINDING_REQUIRED");
    expect(
      (
        screen.getByRole("button", {
          name: "确认使用云端模型",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    // Mismatched binding (bound to claude-sonnet-4 while qwen-max selected) fails closed
    rerender(
      <AidtCloudModelSelector
        policy={presetB}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={CLAUDE_BINDING}
        cloudAuthorized={true}
        hasLocalAttachment={false}
        isSensitiveDoc={false}
        onConfirmCloudSelection={onConfirm}
      />,
    );
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("AUTHORIZATION_BINDING_MISMATCH");

    // Matching binding enables confirmation
    rerender(
      <AidtCloudModelSelector
        policy={presetB}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={QWEN_BINDING}
        cloudAuthorized={true}
        hasLocalAttachment={false}
        isSensitiveDoc={false}
        onConfirmCloudSelection={onConfirm}
      />,
    );
    const confirmButton = screen.getByRole("button", {
      name: "确认使用云端模型",
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(false);
    fireEvent.click(confirmButton);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0]?.[0].modelId).toBe("qwen-max");
  });

  it("B-04: unknown attachment/sensitivity state fails closed, and known attachment requires both privacy override and consent", () => {
    const presetC = createDefaultPolicyForPreset("hybrid-flagship");
    const onConfirm = vi.fn();

    const { rerender } = render(
      <AidtCloudModelSelector
        policy={presetC}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={CLAUDE_BINDING}
        cloudAuthorized={true}
        hasLocalAttachment={undefined}
        isSensitiveDoc={false}
        onConfirmCloudSelection={onConfirm}
      />,
    );

    fireEvent.change(screen.getByLabelText("选择 AIDT 模型"), {
      target: { value: "claude-sonnet-4" },
    });
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN");

    rerender(
      <AidtCloudModelSelector
        policy={presetC}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={CLAUDE_BINDING}
        cloudAuthorized={true}
        hasLocalAttachment={false}
        isSensitiveDoc={undefined}
        onConfirmCloudSelection={onConfirm}
      />,
    );
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("PRIVACY_LOCK_SENSITIVITY_STATE_UNKNOWN");

    rerender(
      <AidtCloudModelSelector
        policy={presetC}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={CLAUDE_BINDING}
        cloudAuthorized={true}
        hasLocalAttachment={true}
        isSensitiveDoc={false}
        onConfirmCloudSelection={onConfirm}
      />,
    );
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("PRIVACY_LOCK_BLOCKED");

    fireEvent.click(
      screen.getByLabelText(
        "隐私锁警告：当前包含本地附件或敏感文档，我确认显式覆盖隐私锁并允许外发至所选云端模型",
      ),
    );
    expect(
      (
        screen.getByRole("button", {
          name: "确认使用云端模型",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    fireEvent.click(
      screen.getByLabelText(
        "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型",
      ),
    );
    const confirmButton = screen.getByRole("button", {
      name: "确认使用云端模型",
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(false);

    fireEvent.click(confirmButton);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(
      onConfirm.mock.calls[0]?.[0].decision.auditFlags.overridesPrivacyLock,
    ).toBe(true);
  });

  it("B-05: Preset D (custom) fails closed on unknown budget state and exhausted budget", () => {
    const presetD = createDefaultPolicyForPreset("custom");
    const onConfirm = vi.fn();

    const { rerender } = render(
      <AidtCloudModelSelector
        policy={presetD}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={QWEN_BINDING}
        cloudAuthorized={true}
        hasLocalAttachment={false}
        isSensitiveDoc={false}
        monthlyBudgetLimitUsd={50}
        monthlyBudgetRemainingUsd={undefined}
        onConfirmCloudSelection={onConfirm}
      />,
    );

    fireEvent.change(screen.getByLabelText("选择 AIDT 模型"), {
      target: { value: "qwen-max" },
    });
    fireEvent.click(
      screen.getByLabelText(
        "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型",
      ),
    );
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("BUDGET_STATE_UNKNOWN");

    rerender(
      <AidtCloudModelSelector
        policy={presetD}
        slotId="chat.reasoning"
        availableCloudModels={SYNTHETIC_CLOUD_MODELS}
        actorUserId={ACTOR_USER_ID}
        authorizationBinding={QWEN_BINDING}
        cloudAuthorized={true}
        hasLocalAttachment={false}
        isSensitiveDoc={false}
        monthlyBudgetLimitUsd={50}
        monthlyBudgetRemainingUsd={0}
        onConfirmCloudSelection={onConfirm}
      />,
    );
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("MONTHLY_BUDGET_EXHAUSTED");
    expect(
      (
        screen.getByRole("button", {
          name: "确认使用云端模型",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("Round 09: Dec 2026 cloud model catalog keeps qwen-max first and dynamically aligns authorizationBinding via onSelectedModelChange under Preset A", () => {
    expect(DEFAULT_AIDT_CLOUD_MODELS.map((m) => m.id)).toEqual([
      "qwen-max",
      "qwen4-max",
      "deepseek-v4-pro",
      "claude-opus-5-5",
      "gpt-6.3-astra",
      "gemini-4-carbon",
    ]);

    const onSelectedModelChangeSpy = vi.fn();
    const onConfirmSpy = vi.fn<(selection: AidtCloudSelectionConfirmation) => void>();

    function DynamicHost() {
      const [selectedId, setSelectedId] = React.useState<string>(
        DEFAULT_AIDT_CLOUD_MODELS[0]?.id ?? "qwen-max",
      );
      const activeOption =
        DEFAULT_AIDT_CLOUD_MODELS.find((m) => m.id === selectedId) ??
        DEFAULT_AIDT_CLOUD_MODELS[0]!;
      const dynamicBinding: AidtCloudAuthorizationBinding = {
        userId: ACTOR_USER_ID,
        modelId: activeOption.id,
        provider: activeOption.provider,
      };
      return (
        <AidtCloudModelSelector
          policy={createDefaultPolicyForPreset("local-only")}
          slotId="chat.fast"
          availableCloudModels={DEFAULT_AIDT_CLOUD_MODELS}
          actorUserId={ACTOR_USER_ID}
          authorizationBinding={dynamicBinding}
          cloudAuthorized={true}
          hasLocalAttachment={false}
          isSensitiveDoc={false}
          onSelectedModelChange={(modelId) => {
            onSelectedModelChangeSpy(modelId);
            setSelectedId(modelId || "qwen-max");
          }}
          onConfirmCloudSelection={onConfirmSpy}
        />
      );
    }

    render(<DynamicHost />);

    const select = screen.getByLabelText("选择 AIDT 模型");
    const confirmButton = screen.getByRole("button", {
      name: "确认使用云端模型",
    }) as HTMLButtonElement;

    // Select qwen4-max -> binding updates dynamically, consent still required under Preset A
    fireEvent.change(select, { target: { value: "qwen4-max" } });
    expect(onSelectedModelChangeSpy).toHaveBeenLastCalledWith("qwen4-max");
    expect(confirmButton.disabled).toBe(true);
    expect(
      screen.getByTestId("aidt-cloud-policy-reason").getAttribute(
        "data-policy-reason",
      ),
    ).toBe("PRESET_A_EXPLICIT_CONSENT_REQUIRED");

    fireEvent.click(
      screen.getByLabelText(
        "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型",
      ),
    );
    expect(confirmButton.disabled).toBe(false);

    // Switching directly to claude-opus-5-5 resets consent and updates binding to Anthropic
    fireEvent.change(select, { target: { value: "claude-opus-5-5" } });
    expect(onSelectedModelChangeSpy).toHaveBeenLastCalledWith("claude-opus-5-5");
    expect(confirmButton.disabled).toBe(true);

    fireEvent.click(
      screen.getByLabelText(
        "我已知晓将覆盖本地默认并显式授权本次 AIDT 调用云端模型",
      ),
    );
    expect(confirmButton.disabled).toBe(false);

    fireEvent.click(confirmButton);
    expect(onConfirmSpy).toHaveBeenCalledTimes(1);
    const confirmed = onConfirmSpy.mock.calls[0]?.[0];
    expect(confirmed?.modelId).toBe("claude-opus-5-5");
    expect(confirmed?.provider).toBe("Anthropic");
    expect(confirmed?.authorizationBinding).toEqual({
      userId: ACTOR_USER_ID,
      modelId: "claude-opus-5-5",
      provider: "Anthropic",
    });
    expect(confirmed?.decision.auditFlags.overridesPresetALocalOnly).toBe(true);
    expect(confirmed?.decision.auditFlags.silentFallbackUsed).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "切回本地默认" }));
    expect(onSelectedModelChangeSpy).toHaveBeenLastCalledWith("");
  });
});
