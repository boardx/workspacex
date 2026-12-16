import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MarkdownProseBlock } from "@/components/chat/markdown-prose";
import { MarkdownMessage } from "@/components/chat/markdown-message";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    parse: vi.fn().mockResolvedValue(true),
    render: vi.fn().mockResolvedValue({ svg: "<svg></svg>" }),
  },
}));

describe("Chat Markdown Math rendering (BL-002)", () => {
  it("renders inline $...$ and display $$...$$ without leaving raw delimiters", () => {
    render(
      <MarkdownMessage
        text={"计算过程：\n\n$$\n17 + 25 = 42\n$$\n\n所以答案是 $42$。"}
      />,
    );

    const root = screen.getByTestId("chat-ai-markdown");
    const block = screen.getByTestId("chat-math-block");
    const inline = screen.getByTestId("chat-math-inline");

    expect(block.tagName).toBe("DIV");
    expect(block).toHaveAttribute("role", "math");
    expect(block).toHaveTextContent("17 + 25 = 42");
    expect(inline).toHaveAttribute("role", "math");
    expect(inline).toHaveTextContent("42");
    expect(root.textContent).not.toContain("$");
  });

  it("renders \\(...\\) and \\[...\\] LaTeX delimiters cleanly", () => {
    render(
      <MarkdownProseBlock
        testId="math-prose"
        text={"Inline \\(17 + 25 = 42\\) and block:\n\n\\[a \\times b = c\\]"}
      />,
    );

    const root = screen.getByTestId("math-prose");
    expect(screen.getByTestId("chat-math-inline")).toHaveTextContent("17 + 25 = 42");
    expect(screen.getByTestId("chat-math-block")).toHaveTextContent("a × b = c");
    expect(root.textContent).not.toContain("\\(");
    expect(root.textContent).not.toContain("\\[");
  });

  it("renders subscripts, superscripts, fractions, roots, and symbols without CommonMark emphasis mangling", () => {
    render(
      <MarkdownProseBlock
        testId="math-rich"
        text={
          "Formula: $x_1^2 + x_2^2 = r^2$, fraction $\\frac{1}{2} + \\sqrt{16} = \\boxed{4.5}$, symbols $\\alpha \\le \\beta \\neq \\gamma$."
        }
      />,
    );

    const root = screen.getByTestId("math-rich");
    // Underscores inside $x_1^2 + x_2^2$ must NOT become <em>
    expect(root.querySelector("em")).toBeNull();
    const inlines = screen.getAllByTestId("chat-math-inline");
    expect(inlines).toHaveLength(3);
    expect(inlines[0]!.querySelectorAll("sub")).toHaveLength(2);
    expect(inlines[0]!.querySelectorAll("sup")).toHaveLength(3);
    expect(inlines[1]!.textContent).toContain("1");
    expect(inlines[1]!.textContent).toContain("2");
    expect(inlines[1]!.textContent).toContain("√16");
    expect(inlines[1]!.textContent).toContain("4.5");
    expect(inlines[2]!.textContent).toContain("α ≤ β ≠ γ");
    expect(root.textContent).not.toContain("$");
  });

  it("preserves currency amounts, escaped dollars, code spans, and fenced code blocks", () => {
    const text = [
      "Costs $5 and $10, range $10-$20, 价格是$100和$200元, escaped \\$17+25\\$.",
      "",
      "Inline code `$17 + 25 = 42$` stays literal.",
      "",
      "```latex",
      "$$17 + 25 = 42$$",
      "```",
    ].join("\n");

    render(<MarkdownProseBlock testId="math-safe" text={text} />);

    const root = screen.getByTestId("math-safe");
    expect(screen.queryByTestId("chat-math-inline")).toBeNull();
    expect(screen.queryByTestId("chat-math-block")).toBeNull();
    expect(root.textContent).toContain("Costs $5 and $10");
    expect(root.textContent).toContain("range $10-$20");
    expect(root.textContent).toContain("价格是$100和$200元");
    expect(root.querySelector("code")?.textContent).toBe("$17 + 25 = 42$");
    expect(root.querySelector("pre code")?.textContent).toContain("$$17 + 25 = 42$$");
  });

  it("handles unclosed streaming delimiters and mixed-paragraph display math safely", () => {
    render(
      <MarkdownProseBlock
        testId="math-stream"
        text={"计算：$$17 + 25 = 42$$ 完毕。\n\nStreaming $$17 + 25 and $42"}
      />,
    );

    const block = screen.getByTestId("chat-math-block");
    // Mixed inside a paragraph -> rendered as <span> (valid HTML inside <p>), not <div>
    expect(block.tagName).toBe("SPAN");
    expect(block).toHaveTextContent("17 + 25 = 42");
    expect(screen.getByTestId("math-stream").textContent).toContain("Streaming $$17 + 25 and $42");
  });

  it("keeps rehype-sanitize XSS protection intact for raw HTML and adversarial math input", () => {
    render(
      <MarkdownProseBlock
        testId="math-xss"
        text={'<script>window.__xss=1</script>\n\nSafe math: $\\text{<script>alert(1)</script>}$'}
      />,
    );

    const root = screen.getByTestId("math-xss");
    expect(root.querySelector("script")).toBeNull();
    expect(screen.getByTestId("chat-math-inline")).toHaveTextContent("<script>alert(1)</script>");
  });

  it("preserves literal $100 currency prices when mixed on the same line with inline LaTeX or arithmetic formulas", () => {
    const text = [
      "Budget is $100, and the formula $17 + 25 = 42$ holds.",
      "",
      "套餐价格$100，公式$x + y = z$与$(17 + 25) = 42$，另外($100)对比$2xy + 3 = 7$。",
    ].join("\n");

    render(<MarkdownProseBlock testId="math-currency-mixed" text={text} />);

    const root = screen.getByTestId("math-currency-mixed");
    expect(root.textContent).toContain("Budget is $100,");
    expect(root.textContent).toContain("套餐价格$100，公式");
    expect(root.textContent).toContain("另外($100)对比");

    const inlines = screen.getAllByTestId("chat-math-inline");
    expect(inlines.map((el) => el.textContent)).toEqual([
      "17 + 25 = 42",
      "x + y = z",
      "(17 + 25) = 42",
      "2xy + 3 = 7",
    ]);
  });
});
