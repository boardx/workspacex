import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";

export function SurveySuccessMarkdown({ markdown }: { markdown: string }) {
  return (
    <div className="chat-markdown min-w-0 max-w-full space-y-3 [overflow-wrap:anywhere]
      [&_a]:whitespace-normal [&_code]:[overflow-wrap:anywhere]
      [&_pre]:max-w-full [&_pre]:whitespace-pre-wrap [&_pre]:text-left
      [&_img]:mx-auto [&_img]:h-auto [&_img]:max-w-full">
      <ReactMarkdown skipHtml rehypePlugins={[rehypeSanitize]}>{markdown}</ReactMarkdown>
    </div>
  );
}
