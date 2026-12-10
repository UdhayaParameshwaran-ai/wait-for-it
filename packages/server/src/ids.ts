import { v7 } from "uuid";

/** Random enough not to be guessed, and sortable by creation time. */
export function newId(): string {
  return v7();
}
