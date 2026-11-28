import { strings } from "./en-AU";

export const t = strings;

/** Replace {placeholders} in a template string. Unknown placeholders are left as-is. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match,
  );
}
