export declare const MAX_SECURE_STORE_BYTES: number;

export type CrashRecord = {
  message: string;
  stack: string | null;
  timestamp: string;
  isFatal: boolean;
};

export declare function utf8ByteLength(value: string): number;
export declare function fitRecordWithinByteLimit(record: CrashRecord, maxBytes?: number): string;
