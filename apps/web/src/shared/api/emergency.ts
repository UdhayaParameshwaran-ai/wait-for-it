import {
  emergencyOptionsSchema,
  itemEmergencySchema,
  reviewDetailSchema,
  reviewQueueSchema,
  timeShareReleaseSchema,
  emergencyRequestViewSchema,
  type CreateEmergencyRequest,
} from "@wfi/contracts";
import { z } from "zod";
import { apiRequest } from "./client";

export const fetchEmergencyOptions = () =>
  apiRequest("/v1/emergency/options", { schema: emergencyOptionsSchema });

export const fetchItemEmergency = (itemId: string) =>
  apiRequest(`/v1/vault/items/${itemId}/emergency`, { schema: itemEmergencySchema });

export const requestEmergency = (itemId: string, body: CreateEmergencyRequest) =>
  apiRequest(`/v1/vault/items/${itemId}/emergency`, {
    method: "POST",
    body,
    schema: emergencyRequestViewSchema,
  });

export const answerEmergency = (itemId: string, message: string) =>
  apiRequest(`/v1/vault/items/${itemId}/emergency/messages`, {
    method: "POST",
    body: { message },
    schema: z.unknown(),
  });

export const cancelEmergency = (itemId: string) =>
  apiRequest(`/v1/vault/items/${itemId}/emergency`, { method: "DELETE", schema: z.unknown() });

export const fetchReleasedTimeShare = (itemId: string) =>
  apiRequest(`/v1/vault/items/${itemId}/time-share`, { schema: timeShareReleaseSchema });

// The reviewer's side.

export const fetchReviewQueue = () =>
  apiRequest("/v1/review/requests", { schema: reviewQueueSchema });

export const fetchReviewDetail = (id: string) =>
  apiRequest(`/v1/review/requests/${id}`, { schema: reviewDetailSchema });

export const askAsReviewer = (id: string, message: string) =>
  apiRequest(`/v1/review/requests/${id}/messages`, {
    method: "POST",
    body: { message },
    schema: z.unknown(),
  });

export const decideAsReviewer = (id: string, decision: "approve" | "refuse", note?: string) =>
  apiRequest(`/v1/review/requests/${id}/decision`, {
    method: "POST",
    body: { decision, ...(note ? { note } : {}) },
    schema: z.unknown(),
  });
