import {
  createNoteResponseSchema,
  deletionScheduleSchema,
  noteManageSchema,
  noteOptionsSchema,
  noteViewSchema,
  type CreateNoteRequest,
} from "@wfi/contracts";
import { z } from "zod";
import { apiRequest } from "./client";

export const fetchNoteOptions = () =>
  apiRequest("/v1/notes/options", { schema: noteOptionsSchema });

export const createNote = (body: CreateNoteRequest) =>
  apiRequest("/v1/notes", { method: "POST", body, schema: createNoteResponseSchema });

export const fetchNote = (id: string, signal?: AbortSignal) =>
  apiRequest(`/v1/notes/${id}`, { schema: noteViewSchema, signal });

// The sender's side: the delete token from the private link proves who is asking.
export const manageNote = (id: string, deleteToken: string) =>
  apiRequest(`/v1/notes/${id}/manage`, {
    method: "POST",
    body: { deleteToken },
    schema: noteManageSchema,
  });

export const startNoteDeletion = (id: string, deleteToken: string) =>
  apiRequest(`/v1/notes/${id}/deletion`, {
    method: "POST",
    body: { deleteToken },
    schema: deletionScheduleSchema,
  });

export const cancelNoteDeletion = (id: string, deleteToken: string) =>
  apiRequest(`/v1/notes/${id}/deletion/cancel`, {
    method: "POST",
    body: { deleteToken },
    schema: z.unknown(),
  });
