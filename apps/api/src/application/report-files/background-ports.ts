import type { FileJob, ReportFileReuseKey } from './job-ports';
import type { ReportFileActor, ReportFileSourceSnapshot } from './ports';

export interface BackgroundReportRecord {
  readonly actor: ReportFileActor;
  readonly job: FileJob;
  readonly requestId: string;
  readonly bindingKey: string;
  readonly renderHash: string;
  readonly snapshot: ReportFileSourceSnapshot;
  readonly downloadFilename: string;
}

export interface BackgroundReportStore {
  get(actor: ReportFileActor, id: string): Promise<BackgroundReportRecord | null>;
  findByRequest(actor: ReportFileActor, requestId: string): Promise<BackgroundReportRecord | null>;
  findReusable(key: ReportFileReuseKey): Promise<BackgroundReportRecord | null>;
  insert(record: BackgroundReportRecord): Promise<boolean>;
  bytes(actor: ReportFileActor, id: string): Promise<Uint8Array | null>;
}
