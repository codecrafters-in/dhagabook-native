import { Linking } from "react-native";

export const WEB = process.env.EXPO_PUBLIC_WEB_URL ?? "https://dhagabook-web.vercel.app";
/** A few computer jobs (Excel files, logo, long templates) are done on the web app: open that page in the browser. */
export const openWeb = (path: string): void => { void Linking.openURL(`${WEB}/app/${path}`); };
