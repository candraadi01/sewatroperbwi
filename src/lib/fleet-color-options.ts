export const fleetColors = ["putih", "kuning", "oranye", "hijau"] as const;
export type FleetColor = string;
type CustomColor = { name: string; swatch: string };

export const fleetColorDisplay = {
  putih: { label: "Putih", swatch: "#fff" },
  kuning: { label: "Kuning", swatch: "#f6ce38" },
  oranye: { label: "Oranye", swatch: "#ed782d" },
  hijau: { label: "Hijau", swatch: "#658452" },
} satisfies Record<(typeof fleetColors)[number], { label: string; swatch: string }>;

export const fleetColorNamePattern = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,29}$/u;
export const fleetSwatchPattern = /^#[0-9a-f]{6}$/i;
export const maxCustomFleetColors = 12;

export function readFleetColors(value: unknown): FleetColor[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((color): color is string => typeof color === "string" && fleetColorNamePattern.test(color)))]
    : [];
}

export function getFleetColorDisplay(color: FleetColor) {
  return fleetColors.includes(color as (typeof fleetColors)[number])
    ? fleetColorDisplay[color as (typeof fleetColors)[number]]
    : { label: color, swatch: "#94a3b8" };
}

export function readFleetColorSettings(value: unknown) {
  const record = value && typeof value === "object" && !Array.isArray(value)
    ? value as { available?: unknown; custom?: unknown }
    : null;
  const custom: CustomColor[] = [];
  const seen = new Set<string>(fleetColors);
  if (Array.isArray(record?.custom)) {
    for (const item of record.custom) {
      if (custom.length >= maxCustomFleetColors) break;
      if (typeof item?.name !== "string" || !fleetColorNamePattern.test(item.name) ||
          typeof item?.swatch !== "string" || !fleetSwatchPattern.test(item.swatch) || seen.has(item.name.toLowerCase())) continue;
      seen.add(item.name.toLowerCase());
      custom.push({ name: item.name, swatch: item.swatch });
    }
  }
  const options = [
    ...fleetColors.map((color) => ({ name: color, ...fleetColorDisplay[color] })),
    ...custom.map((color) => ({ ...color, label: color.name })),
  ];
  const selected = readFleetColors(record?.available ?? value);
  return { options, custom, available: options.filter((color) => selected.includes(color.name)).map((color) => color.name) };
}
