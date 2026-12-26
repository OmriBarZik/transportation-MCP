import type { TransitService } from "../service.ts";

/** What a stop's board is drawn from: the stop, live or planned, and the filters. */
export type StopBoardArgs = {
  stop_code: string;
  planned?: boolean;
  line?: string;
  line_ref?: string;
  to_stop?: string;
  date?: string;
  from_time?: string;
  language?: "he" | "en";
};

export type StopBoardProps = { service: TransitService; args: StopBoardArgs };
