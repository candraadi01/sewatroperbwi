import assert from "node:assert/strict";
import { test } from "node:test";
import { getFleetColorDisplay, readFleetColors, readFleetColorSettings } from "../src/lib/fleet-color-options";

test("legacy color settings keep available selections and explicit empty settings", () => {
  const legacy = readFleetColorSettings(["hijau", "oranye"]);
  assert.deepEqual(legacy.available, ["oranye", "hijau"]);
  assert.equal(legacy.options.length, 4);
  assert.deepEqual(readFleetColorSettings([]).available, []);
});

test("custom colors keep their swatch and can be disabled independently", () => {
  const settings = readFleetColorSettings({
    available: ["putih", "Biru tua", "Tidak terdaftar"],
    custom: [
      { name: "Biru tua", swatch: "#123456" },
      { name: "BIRU TUA", swatch: "#000000" },
      { name: "Abu-abu", swatch: "#334455" },
      { name: "Ungu", swatch: "red" },
    ],
  });
  assert.deepEqual(settings.available, ["putih", "Biru tua"]);
  assert.deepEqual(settings.options.slice(4), [
    { name: "Biru tua", swatch: "#123456", label: "Biru tua" },
    { name: "Abu-abu", swatch: "#334455", label: "Abu-abu" },
  ]);
  assert.deepEqual(readFleetColors(["Biru tua", "Biru tua", "<script>"]), ["Biru tua"]);
  assert.equal(getFleetColorDisplay("Biru tua").label, "Biru tua");
});
