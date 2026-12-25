import { Image, View } from "react-native";
import { initials } from "./format";
import { Txt, t } from "./ui";

/** The profile photo, or the first letters of the name. */
export const PersonPhoto = ({ name, uri, size = 56 }: { name: string; uri?: string | null; size?: number }) => uri
  ? <Image accessibilityLabel={`Photo of ${name}`} source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} />
  : <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt size={Math.round(size * 0.36)} weight="700" tone={t.primary}>{initials(name)}</Txt></View>;
