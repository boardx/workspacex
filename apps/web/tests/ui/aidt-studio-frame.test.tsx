import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AidtStudioFrame } from "@/features/aidt/components/aidt-studio-frame";

const nav = vi.hoisted(() => ({ search: "" }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));

describe("AidtStudioFrame", () => {
  beforeEach(() => {
    nav.search = "";
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("renders default iframe src /_aidt/index.html and back link to /aidt", () => {
    render(<AidtStudioFrame />);

    const iframe = screen.getByTestId("aidt-studio-iframe");
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html");
    expect(iframe).toHaveAttribute(
      "allow",
      "microphone; clipboard-read; clipboard-write; fullscreen",
    );

    const backLink = screen.getByTestId("aidt-studio-back");
    expect(backLink).toHaveAttribute("href", "/aidt");
    expect(screen.getByRole("heading", { name: "AIDT Studio · 完整工作台" })).toBeVisible();
  });

  it("forwards ?view=academy to the studio iframe URL", () => {
    nav.search = "view=academy";
    render(<AidtStudioFrame />);

    expect(screen.getByTestId("aidt-studio-iframe")).toHaveAttribute(
      "src",
      "/_aidt/index.html?view=academy",
    );
    expect(screen.getByTestId("aidt-studio-tab-academy")).toHaveAttribute("aria-pressed", "true");
  });

  it("switches quick views between workshop, academy, and models", () => {
    render(<AidtStudioFrame />);

    const iframe = screen.getByTestId("aidt-studio-iframe");
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html");

    fireEvent.click(screen.getByTestId("aidt-studio-tab-academy"));
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html?view=academy");
    expect(screen.getByTestId("aidt-studio-tab-academy")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByTestId("aidt-studio-tab-models"));
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html?view=models");
    expect(screen.getByTestId("aidt-studio-tab-models")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByTestId("aidt-studio-tab-workshop"));
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html?view=workshop");
    expect(screen.getByTestId("aidt-studio-tab-workshop")).toHaveAttribute("aria-pressed", "true");
  });

  it("respects NEXT_PUBLIC_AIDT_STUDIO_URL override while preserving view", () => {
    vi.stubEnv("NEXT_PUBLIC_AIDT_STUDIO_URL", "https://studio.example.test/index.html");
    nav.search = "view=models";
    render(<AidtStudioFrame />);

    expect(screen.getByTestId("aidt-studio-iframe")).toHaveAttribute(
      "src",
      "https://studio.example.test/index.html?view=models",
    );
  });
});
