/** Seconds worked on a step of a production order, with the stretch that is running now. */
export const WORKED = "worked_sec + coalesce(extract(epoch FROM now() - running_since), 0)::int";
