import { mapUrl, spotText, type PunchSpot } from "@dhagabook/shared";

/** Where a punch was made, in a few words, with a link to the map while the exact point is kept. */
export function Spot({ spot }: { spot?: PunchSpot | null }) {
  if (!spot) return null;
  const url = mapUrl(spot), off = spot.accuracyM && spot.accuracyM > 100 ? ` (may be off by ${spot.accuracyM} m)` : "";
  return <>{spotText(spot)}{off}{url && <>{" "}<a href={url} target="_blank" rel="noreferrer">Map</a></>}</>;
}
