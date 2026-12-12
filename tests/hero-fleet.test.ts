import assert from "node:assert/strict";
import test from "node:test";
import { defaultHeroFleet, heroFleetSchema, heroFleetSlide, readHeroFleet } from "../src/lib/hero-fleet";
import { detectHeroPhotoFlip } from "../src/lib/hero-photo";

test("legacy Ivory uses the new matching body and keeps four carousel positions", () => {
  const slots = readHeroFleet(null, [{ name: "Jeep Putih", photo: "/images/landing/fleet-ivory.webp" }]);
  assert.equal(slots.length, 4);
  const slide = heroFleetSlide(slots[0]);
  assert.equal(slide.name, "Jeep Putih");
  assert.equal(slide.photo, "/images/landing/fleet-ivory-matched.webp");
  assert.ok(slide.wheels?.length);
});

test("configuration uses a saved uploaded photo when valid and rejects external photo hosts", () => {
  const photo = "https://res.cloudinary.com/example/image/upload/v123/troper-bwi/jeep.webp";
  const saved = defaultHeroFleet.map((slot, i) => i === 1 ? { ...slot, photo, flip: true } : slot);
  assert.deepEqual(heroFleetSlide(readHeroFleet(saved, null)[1]), {
    name: saved[1].name, photo, flip: true,
  });
  assert.ok(!heroFleetSchema.safeParse(saved.slice(1)).success);
  assert.ok(!heroFleetSchema.safeParse([{ ...saved[0], photo: "https://untrusted.example/jeep.webp" }, ...saved.slice(1)]).success);
});

test("orientation detects a mirrored frame and returns uncertainty for a symmetric frame", () => {
  const left = new Uint8ClampedArray(48 * 32 * 4);
  const right = new Uint8ClampedArray(left.length);
  for (let y = 5; y < 26; y++) {
    for (let x = 2; x < 28; x++) {
      if (y < 13 && x < 13) continue;
      left[(y * 48 + x) * 4 + 3] = 255;
      right[(y * 48 + 47 - x) * 4 + 3] = 255;
    }
  }
  assert.equal(detectHeroPhotoFlip(left, [left]), false);
  assert.equal(detectHeroPhotoFlip(right, [left]), true);
  assert.equal(detectHeroPhotoFlip(new Uint8ClampedArray(left.length), [left]), null);
});
