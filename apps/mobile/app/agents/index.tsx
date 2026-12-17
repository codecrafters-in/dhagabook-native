import { Redirect } from "expo-router";

/** Agents live in the Parties list (Agents tab), the same as the web Agents page. */
export default function Agents() { return <Redirect href="/parties?kind=agent" />; }
