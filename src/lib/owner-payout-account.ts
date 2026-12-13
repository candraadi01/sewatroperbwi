export const ownerBankNames = [
  "BCA (Bank Central Asia)", "Bank Mandiri", "Bank BRI (Bank Rakyat Indonesia)", "Bank BNI",
  "Bank Syariah Indonesia (BSI)", "Bank Jatim", "Bank CIMB Niaga",
];

export const ownerAccountNumberPattern = "(?=.*[1-9])[0-9]{4,35}";
const validAccountNumber = new RegExp(`^${ownerAccountNumberPattern}$`);

export function normalizeOwnerAccountNumber(value: string) {
  return value.replace(/[\s-]+/g, "");
}

export function isOwnerAccountNumber(value: string) {
  return validAccountNumber.test(value);
}

export function getOwnerPayoutAccount(metadata: Record<string, unknown>) {
  const number = typeof metadata.account_number === "string"
    ? normalizeOwnerAccountNumber(metadata.account_number)
    : "";
  if (!isOwnerAccountNumber(number)) {
    return { bankName: "", accountNumber: "", accountHolder: "" };
  }
  return {
    bankName: typeof metadata.bank_name === "string" ? metadata.bank_name : "",
    accountNumber: number,
    accountHolder: typeof metadata.account_holder === "string" ? metadata.account_holder : "",
  };
}
