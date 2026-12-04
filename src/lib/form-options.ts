export const SUFFIX_VALUES = ["None", "Jr.", "Sr.", "II", "III", "IV"] as const;
export const SUFFIX_OPTIONS = SUFFIX_VALUES.map((value) => ({ value, label: value }));

export function suffixOptionValue(value: string | null | undefined) {
  const normalized = value?.trim().toLowerCase();
  return SUFFIX_OPTIONS.find((option) => option.value.toLowerCase() === normalized)?.value ?? "None";
}

export function sanitizePhoneInput(value: string) {
  const cleaned = value.replace(/[^\d+]/g, "");
  return `${cleaned.startsWith("+") ? "+" : ""}${cleaned.replace(/\+/g, "").slice(0, 15)}`;
}
