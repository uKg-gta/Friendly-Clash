export type ValidationResult =
  | { ok: true; value: string }
  | { ok: false; message: string };

export function validateUsername(input: string): ValidationResult;
export function validateDisplayName(input: string): ValidationResult;
