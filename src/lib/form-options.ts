export const SUFFIX_VALUES = ["None", "Jr.", "Sr.", "II", "III", "IV"] as const;
export const SUFFIX_OPTIONS = [
  ...SUFFIX_VALUES.map((value) => ({ value, label: value })),
  { value: "Others", label: "Others" },
];

export function suffixOptionValue(value: string | null | undefined) {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return "None";
  return SUFFIX_OPTIONS.find((option) => option.value.toLowerCase() === normalized)?.value ?? "Others";
}

export function sanitizePhoneInput(value: string) {
  const cleaned = value.replace(/[^\d+]/g, "");
  return `${cleaned.startsWith("+") ? "+" : ""}${cleaned.replace(/\+/g, "").slice(0, 15)}`;
}

export function sanitizeNameInput(value: string) {
  return value.replace(/\p{N}/gu, "");
}

export const NAME_WITHOUT_NUMBERS = /^[^\p{N}]*$/u;
