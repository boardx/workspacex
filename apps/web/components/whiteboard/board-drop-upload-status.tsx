import { Button } from "@/components/ui/button";
import { X } from "lucide-react";
import { BOARD_DROP_QUEUE_LIMIT, type useBoardDropUpload } from "./use-board-drop-upload";

export function BoardDropUploadStatus({ upload, blocked }: {
  upload: ReturnType<typeof useBoardDropUpload>;
  blocked: boolean;
}) {
  const { items, limitHit, clear, retry } = upload;
  const pending = items.filter(item => item.error === null);
  const failed = items.filter(item => item.error !== null);
  if (!items.length && !limitHit) return null;
  return (
    <div data-testid="board-file-upload-status" role={failed.length || limitHit ? "alert" : "status"}
      className="absolute bottom-24 right-4 z-40 w-fit max-w-[min(24rem,calc(100%-2rem))] rounded-lg border border-border bg-card px-3 py-2 text-12 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 break-words">
          {pending.length ? pending.length === 1 ? `正在上传 ${pending[0]!.file.name}` : `正在上传 ${pending.length} 个文件` : failed.length ? `${failed.length} 个文件未加入白板` : "部分文件未加入队列"}
        </span>
        <Button size="icon" variant="ghost" className="shrink-0" aria-label={pending.length ? "取消上传" : "关闭上传提示"} onClick={clear}><X className="h-4 w-4" /></Button>
      </div>
      {limitHit ? <p>最多同时排队 {BOARD_DROP_QUEUE_LIMIT} 个文件，其余文件可稍后再拖入。</p> : null}
      {failed.length ? <ul className="max-h-32 overflow-auto break-words">
        {failed.map(item => <li key={item.id}>{item.file.name} · {item.error}</li>)}
      </ul> : null}
      {!pending.length && failed.length ? <Button size="sm" variant="ghost" disabled={blocked} onClick={retry}>重试文件</Button> : null}
    </div>
  );
}
