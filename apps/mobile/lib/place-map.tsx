import { useEffect, useRef } from "react";
import { View } from "react-native";
import MapView, { Circle, Marker, type Region } from "react-native-maps";
import { t } from "./ui";

export interface PlaceMapProps { at: { lat: number; lng: number } | null; radiusM: number; onMove: (p: { lat: number; lng: number }) => void }
const INDIA: Region = { latitude: 22.5, longitude: 79, latitudeDelta: 26, longitudeDelta: 26 };
const around = (p: { lat: number; lng: number }, m: number): Region => { const d = (m * 3) / 111_195; return { latitude: p.lat, longitude: p.lng, latitudeDelta: d, longitudeDelta: d }; };

/** A map with the pin and the circle people must be inside. Tap, or hold and drag the pin, to move it. */
export function PlaceMap({ at, radiusM, onMove }: PlaceMapProps) {
  const map = useRef<MapView>(null), mine = useRef(""), lat = at?.lat, lng = at?.lng;
  useEffect(() => {
    if (lat === undefined || lng === undefined) return;
    if (mine.current === `${lat},${lng},${radiusM}`) return; // moved here by hand: leave the map where it is
    map.current?.animateToRegion(around({ lat, lng }, radiusM), 400);
  }, [lat, lng, radiusM]);
  const move = (c: { latitude: number; longitude: number }) => { mine.current = `${c.latitude},${c.longitude},${radiusM}`; onMove({ lat: c.latitude, lng: c.longitude }); };
  const c = at ? { latitude: at.lat, longitude: at.lng } : null;
  return (
    <View style={{ height: 240, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: t.line }}>
      <MapView ref={map} style={{ flex: 1 }} initialRegion={at ? around(at, radiusM) : INDIA} onPress={(e) => move(e.nativeEvent.coordinate)} rotateEnabled={false} pitchEnabled={false} toolbarEnabled={false} accessibilityLabel="Map of the work location">
        {c ? <Circle center={c} radius={radiusM} strokeColor={t.primary} strokeWidth={2} fillColor="rgba(12,107,82,0.15)" /> : null}
        {c ? <Marker coordinate={c} draggable onDragEnd={(e) => move(e.nativeEvent.coordinate)} /> : null}
      </MapView>
    </View>
  );
}
