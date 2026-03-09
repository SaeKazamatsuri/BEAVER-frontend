import type {
  BootstrapResponse,
  CommentItem,
  CreateCommentPayload,
} from "./types";
import {
  isBootstrapResponse,
  isCommentItem,
  isErrorResponse,
} from "./types";

const DEFAULT_API_BASE_URL = "https://api.beaver.works";
const DEFAULT_WS_BASE_URL = "wss://api.beaver.works/ws";

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

const API_BASE_URL = trimTrailingSlash(
  import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE_URL,
);
const WS_BASE_URL = import.meta.env.VITE_WS_BASE_URL ?? DEFAULT_WS_BASE_URL;

function buildApiUrl(path: string): URL {
  return new URL(path, `${API_BASE_URL}/`);
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (isErrorResponse(data)) {
      return data.error;
    }
  } catch {
    return `${response.status} ${response.statusText}`;
  }

  return `${response.status} ${response.statusText}`;
}

export function resolveApiUrl(path: string): string {
  return buildApiUrl(path).toString();
}

export function buildWsUrl(session: string): string {
  const url = new URL(WS_BASE_URL);
  url.searchParams.set("session", session);
  return url.toString();
}

export async function fetchBootstrap(rawSession: string): Promise<BootstrapResponse> {
  const url = buildApiUrl("/api/bootstrap");
  if (rawSession.trim().length > 0) {
    url.searchParams.set("session", rawSession);
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data: unknown = await response.json();
  if (!isBootstrapResponse(data)) {
    throw new Error("Invalid bootstrap response");
  }

  return data;
}

export async function postComment(
  payload: CreateCommentPayload,
): Promise<CommentItem> {
  const response = await fetch(buildApiUrl("/api/comments"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data: unknown = await response.json();
  if (!isCommentItem(data)) {
    throw new Error("Invalid comment response");
  }

  return data;
}
