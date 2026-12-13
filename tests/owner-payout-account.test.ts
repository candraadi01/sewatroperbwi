import assert from "node:assert/strict";
import { test } from "node:test";
import { getOwnerPayoutAccount, isOwnerAccountNumber, normalizeOwnerAccountNumber } from "../src/lib/owner-payout-account";

test("Owner payout prefills only a real account recorded on the Owner's profile", () => {
  const blank = { bankName: "", accountNumber: "", accountHolder: "" };
  assert.deepEqual(getOwnerPayoutAccount({}), blank);
  assert.deepEqual(getOwnerPayoutAccount({
    bank_name: "BCA (Bank Central Asia)", account_number: "000000", account_holder: "Nama Usaha",
  }), blank);
  assert.deepEqual(getOwnerPayoutAccount({
    bank_name: "Bank Mandiri", account_number: "003-456 789", account_holder: "Nama Pemilik",
  }), { bankName: "Bank Mandiri", accountNumber: "003456789", accountHolder: "Nama Pemilik" });
  assert.equal(isOwnerAccountNumber(normalizeOwnerAccountNumber("ABC-1234")), false);
});
