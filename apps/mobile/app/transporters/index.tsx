import { Redirect } from "expo-router";

/** Transporters live in the Parties list (Transporters tab). */
export default function Transporters() { return <Redirect href="/parties?kind=transporter" />; }
