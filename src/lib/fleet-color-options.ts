export const fleetColors = ["putih", "kuning", "oranye", "hijau"] as const;
export type FleetColor = (typeof fleetColors)[number];

export const fleetColorDisplay = {
  putih: { label: "Putih", swatch: "#fff" },
  kuning: { label: "Kuning", swatch: "#f6ce38" },
  oranye: { label: "Oranye", swatch: "#ed782d" },
  hijau: { label: "Hijau", swatch: "#658452" },
} satisfies Record<FleetColor, { label: string; swatch: string }>;

export function readFleetColors(value: unknown): FleetColor[] {
  return Array.isArray(value) ? fleetColors.filter((color) => value.includes(color)) : [];
}
