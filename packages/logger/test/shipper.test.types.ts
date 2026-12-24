export type Received = { path: string; authorization: string | null; body: string };

export type OtlpAttribute = { key: string; value: Record<string, unknown> };

export type OtlpLogRecord = {
  severityText: string;
  severityNumber: number;
  body: { stringValue: string };
  attributes: OtlpAttribute[];
};

export type OtlpLogsBody = {
  resourceLogs: {
    resource: { attributes: OtlpAttribute[] };
    scopeLogs: { logRecords: OtlpLogRecord[] }[];
  }[];
};
