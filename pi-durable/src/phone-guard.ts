const EMERGENCY_AND_SERVICE_CODES = new Set([
  "000", "112", "211", "311", "411", "511", "611", "711", "811", "911", "988", "999",
]);

const BLOCKED_NANP_PREFIXES = new Set([
  "211", "311", "411", "511", "611", "711", "811", "911", "988",
]);

const PREMIUM_RATE_AREA_CODES = new Set(["900", "976"]);

const NON_US_NANP_AREA_CODES = new Set([
  "204", "226", "236", "249", "250", "263", "289", "306", "343", "354", "365", "367", "368",
  "382", "387", "403", "416", "418", "428", "431", "437", "438", "450", "468", "474", "506",
  "514", "519", "548", "579", "581", "584", "587", "604", "613", "639", "647", "672", "683",
  "705", "709", "742", "753", "778", "780", "782", "807", "819", "825", "867", "873", "879",
  "902", "905", "942",
  "242", "246", "264", "268", "284", "345", "441", "473", "649", "658", "664", "721", "758",
  "767", "784", "809", "829", "849", "868", "869", "876",
]);

export interface PhoneValidationResult {
  readonly valid: boolean;
  readonly normalized?: string;
  readonly code?: "invalid_phone" | "emergency_number_blocked" | "unsupported_destination" | "premium_rate_blocked";
  readonly error?: string;
}

export function validateUsPhoneNumber(phone: unknown, fieldName = "to"): PhoneValidationResult {
  if (typeof phone !== "string" || !phone.trim()) {
    return {
      valid: false,
      code: "invalid_phone",
      error: `${fieldName}: Phone number is required in US +1 E.164 format (for example +14155550123).`,
    };
  }

  const compact = phone.trim().replace(/[\s().-]+/g, "");
  const digitsOnly = compact.startsWith("+") ? compact.slice(1) : compact;

  if (
    EMERGENCY_AND_SERVICE_CODES.has(compact) ||
    EMERGENCY_AND_SERVICE_CODES.has(digitsOnly) ||
    (compact.startsWith("+1") && EMERGENCY_AND_SERVICE_CODES.has(compact.slice(2))) ||
    (digitsOnly.startsWith("1") && EMERGENCY_AND_SERVICE_CODES.has(digitsOnly.slice(1)))
  ) {
    return {
      valid: false,
      code: "emergency_number_blocked",
      error: `${fieldName}: Emergency and N11 service numbers cannot be dialed through ClawCall.`,
    };
  }

  if ((compact.startsWith("+") && !compact.startsWith("+1")) || compact.startsWith("011")) {
    return {
      valid: false,
      code: "unsupported_destination",
      error: `${fieldName}: ClawCall supports US +1 numbers only.`,
    };
  }

  if (!compact.startsWith("+1")) {
    return {
      valid: false,
      code: "invalid_phone",
      error: `${fieldName}: Phone number must use US +1 E.164 format (for example +14155550123).`,
    };
  }

  const national = compact.slice(2);
  if (!/^\d{10}$/.test(national)) {
    return {
      valid: false,
      code: "invalid_phone",
      error: `${fieldName}: US +1 numbers must have exactly 10 digits after +1.`,
    };
  }

  const area = national.slice(0, 3);
  const exchange = national.slice(3, 6);

  if (BLOCKED_NANP_PREFIXES.has(area) || BLOCKED_NANP_PREFIXES.has(exchange)) {
    return {
      valid: false,
      code: "emergency_number_blocked",
      error: `${fieldName}: Emergency and N11 service codes cannot be dialed through ClawCall.`,
    };
  }

  if (PREMIUM_RATE_AREA_CODES.has(area)) {
    return {
      valid: false,
      code: "premium_rate_blocked",
      error: `${fieldName}: Premium-rate numbers (${area}) cannot be dialed through ClawCall.`,
    };
  }

  if (area[0] === "0" || area[0] === "1" || exchange[0] === "0" || exchange[0] === "1") {
    return {
      valid: false,
      code: "invalid_phone",
      error: `${fieldName}: Invalid US +1 area or exchange code.`,
    };
  }

  if (NON_US_NANP_AREA_CODES.has(area)) {
    return {
      valid: false,
      code: "unsupported_destination",
      error: `${fieldName}: Area code ${area} is outside the US. ClawCall supports US +1 numbers only.`,
    };
  }

  return { valid: true, normalized: `+1${national}` };
}

export interface CompiledAllowlist {
  readonly active: boolean;
  readonly invalidReason?: string;
  readonly allowed: ReadonlySet<string>;
}

/**
 * Compile an optional number allowlist fail-closed: if any entry is invalid,
 * every outbound call is refused rather than silently widening the list.
 */
export function compileAllowlist(numbers: readonly string[] | undefined): CompiledAllowlist {
  if (numbers === undefined) {
    return { active: false, allowed: new Set() };
  }
  const normalized = new Set<string>();
  for (const raw of numbers) {
    const check = validateUsPhoneNumber(raw, "allowedNumbers");
    if (!check.valid || !check.normalized) {
      return {
        active: true,
        invalidReason: `allowedNumbers configuration is invalid (${check.error ?? "bad entry"}); refusing all calls fail-closed.`,
        allowed: new Set(),
      };
    }
    normalized.add(check.normalized);
  }
  return { active: true, allowed: normalized };
}

export function extractPhoneFields(input: Record<string, unknown>): Array<{ field: string; value: unknown }> {
  const fields: Array<{ field: string; value: unknown }> = [];
  if ("to" in input) fields.push({ field: "to", value: input.to });
  if ("from" in input && input.from !== undefined && input.from !== null && input.from !== "") {
    fields.push({ field: "from", value: input.from });
  }
  const handoff = input.handoff;
  if (handoff && typeof handoff === "object" && !Array.isArray(handoff)) {
    const h = handoff as Record<string, unknown>;
    if ("number" in h && h.number !== undefined && h.number !== null && h.number !== "") {
      fields.push({ field: "handoff.number", value: h.number });
    }
    if (Array.isArray(h.contacts)) {
      h.contacts.forEach((contact, index) => {
        if (contact && typeof contact === "object" && "number" in contact) {
          fields.push({
            field: `handoff.contacts[${index}].number`,
            value: (contact as Record<string, unknown>).number,
          });
        }
      });
    }
  }
  return fields;
}

export function validateCallDestinationArgs(
  input: Record<string, unknown>,
  allowlist: CompiledAllowlist,
): string | undefined {
  if (allowlist.active && allowlist.invalidReason) {
    return allowlist.invalidReason;
  }

  const phoneFields = extractPhoneFields(input);
  if (!phoneFields.some((entry) => entry.field === "to")) {
    return "to: Phone number is required in US +1 E.164 format (for example +14155550123).";
  }

  for (const entry of phoneFields) {
    const check = validateUsPhoneNumber(entry.value, entry.field);
    if (!check.valid || !check.normalized) {
      return check.error ?? `${entry.field}: Invalid US +1 phone number.`;
    }
    if (allowlist.active && entry.field !== "from" && !allowlist.allowed.has(check.normalized)) {
      return `${entry.field}: ${check.normalized} is not in allowedNumbers.`;
    }
  }
  return undefined;
}
