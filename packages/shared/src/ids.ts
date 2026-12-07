import { z } from "zod";

/** Every row id is a UUID. Teams are the tenant boundary (see RLS in the API). */
export const IdSchema = z.uuid();
export type Id = z.infer<typeof IdSchema>;
