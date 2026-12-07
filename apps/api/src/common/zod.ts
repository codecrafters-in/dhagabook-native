import { BadRequestException } from "@nestjs/common";
import type { z } from "zod";

/** Validate a request body or query with a shared Zod schema; 400 with field messages on failure. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    throw new BadRequestException({ message: "Invalid input", issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
  }
  return r.data;
}
