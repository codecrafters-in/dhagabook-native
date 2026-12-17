import { SkelBlock } from "../components/ds";

/** Shown while a page of the app is being fetched, so a click never leaves a blank screen. */
export default function Loading() { return <div aria-busy="true"><SkelBlock /></div>; }
