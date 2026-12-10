/** Compliance item kinds (DB-free so validation schemas can share them). */
export const COMPLIANCE_KINDS = [
  "gas_certificate",
  "electrical_eicr",
  "epc",
  "smoke_co_check",
  "selective_licence",
  "inspection",
  "insurance",
  "custom",
] as const;
