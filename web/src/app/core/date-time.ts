import { AbstractControl, ValidationErrors } from '@angular/forms';

const DATE_TIME_LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Formats an instant as a browser-local `YYYY-MM-DDTHH:mm` value for `<input type="datetime-local">`.
 */
export function formatDateTimeLocal(value: Date | undefined | null): string {
  if (!value || Number.isNaN(value.getTime())) return '';

  return [
    value.getFullYear(),
    '-',
    pad(value.getMonth() + 1),
    '-',
    pad(value.getDate()),
    'T',
    pad(value.getHours()),
    ':',
    pad(value.getMinutes())
  ].join('');
}

/**
 * Parses a `<input type="datetime-local">` value (`YYYY-MM-DDTHH:mm`) as browser local wall-clock time.
 */
export function parseDateTimeLocal(value: string): Date | null {
  const match = DATE_TIME_LOCAL_PATTERN.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const parsed = new Date(year, month - 1, day, hour, minute, second, 0);
  if (Number.isNaN(parsed.getTime())) return null;

  // Reject impossible calendar dates like 2026-02-31 and non-existent local times during spring-forward.
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
    return null;
  }

  if (parsed.getHours() !== hour || parsed.getMinutes() !== minute) return null;
  return parsed;
}

export function dateTimeLocalValidator(control: AbstractControl<string>): ValidationErrors | null {
  const value = control.value;
  if (!value) return null;
  return parseDateTimeLocal(value) ? null : { dateTimeLocal: true };
}
