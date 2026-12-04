/** Use the school's local calendar year even when the app server runs in UTC. */
export function currentCalendarYear(): number {
  return Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      year: "numeric",
    }).format(new Date()),
  );
}

export function latestAllowedSchoolYear(year = currentCalendarYear()): string {
  return `${year}-${year + 1}`;
}

export function currentSchoolYearError(year = currentCalendarYear()): string {
  const latest = latestAllowedSchoolYear(year);
  return `Enter a school year in YYYY-YYYY format, no later than ${latest}.`;
}

export function isValidSchoolYear(value: string): boolean {
  const match = /^(\d{4})-(\d{4})$/.exec(value.trim());
  return Boolean(match && Number(match[2]) === Number(match[1]) + 1);
}

export const SCHOOL_YEAR_PATTERN = "[0-9]{4}-[0-9]{4}";
export const SCHOOL_YEAR_FORMAT_ERROR = "Enter a school year in YYYY-YYYY format, such as 2025-2026.";

/** Accept a consecutive school-year range only when it starts by this calendar year. */
export function isAllowedCurrentSchoolYear(value: string, year = currentCalendarYear()): boolean {
  const match = /^(\d{4})-(\d{4})$/.exec(value.trim());
  if (!match) return false;

  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  return endYear === startYear + 1 && startYear <= year;
}
