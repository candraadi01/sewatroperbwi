import { z } from "zod";

export const heroFleetSettingKey = "hero_fleet_slides";
export const heroFleetPresets = {
  olive: { label: "Hijau Olive", name: "Trooper Olive", photo: "/images/landing/fleet-olive.webp", wheels: [[51, 76], [87, 74]] },
  ivory: { label: "Putih Ivory", name: "Trooper Ivory", photo: "/images/landing/fleet-ivory-matched.webp", wheels: [[51, 76], [87, 73]] },
  ember: { label: "Merah Ember", name: "Trooper Ember", photo: "/images/landing/fleet-ember.webp", wheels: [[54, 77], [88, 75]] },
  navy: { label: "Biru Navy", name: "Trooper Navy", photo: "/images/landing/fleet-navy.webp", wheels: [[47, 78], [82, 76]] },
} as const;

export const heroFleetColors = ["olive", "ivory", "ember", "navy"] as const;
const photoPath = z.string().max(500).regex(
  /^(?:\/images\/[a-zA-Z0-9_./-]+|https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9_-]+\/image\/upload\/[a-zA-Z0-9_.,/-]+)\.(?:jpe?g|png|webp)$/i,
);

const slotSchema = z.object({
  preset: z.enum(heroFleetColors),
  name: z.string().trim().min(1).max(48),
  photo: photoPath.nullable(),
  flip: z.boolean(),
}).strict();
export const heroFleetSchema = z.array(slotSchema).length(4);
export type HeroFleetSlot = z.infer<typeof slotSchema>;
export type FleetSlide = {
  name: string;
  photo: string;
  flip?: boolean;
  wheels?: readonly (readonly [number, number])[];
};

export const defaultHeroFleet: HeroFleetSlot[] = heroFleetColors.map((preset) => ({
  preset, name: heroFleetPresets[preset].name, photo: null, flip: false,
}));

export function readHeroFleet(saved: unknown, legacy: unknown): HeroFleetSlot[] {
  const parsed = heroFleetSchema.safeParse(saved);
  if (parsed.success) return parsed.data;

  const legacySlides = z.array(z.object({ name: slotSchema.shape.name, photo: photoPath })).safeParse(legacy);
  return defaultHeroFleet.map((fallback, index) => {
    const old = legacySlides.success ? legacySlides.data[index] : undefined;
    if (!old) return fallback;
    const preset = heroFleetColors.find((key) => heroFleetPresets[key].photo === old.photo ||
      (key === "ivory" && old.photo === "/images/landing/fleet-ivory.webp"));
    return { ...fallback, preset: preset ?? fallback.preset, name: old.name, photo: preset ? null : old.photo };
  });
}

export function heroFleetSlide(slot: HeroFleetSlot): FleetSlide {
  const preset = heroFleetPresets[slot.preset];
  return slot.photo ? { name: slot.name, photo: slot.photo, flip: slot.flip }
    : { name: slot.name, photo: preset.photo, wheels: preset.wheels };
}
