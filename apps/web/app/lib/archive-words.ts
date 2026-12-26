/** What every delete in the app says: nothing is lost until it is deleted from the Archive too. */
export const toArchive = (extra = "", many = false): string => `${many ? "They move" : "It moves"} to the Archive, and you can bring ${many ? "them" : "it"} back from there.${extra ? ` ${extra}` : ""}`;
