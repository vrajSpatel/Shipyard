import { io } from 'socket.io-client';

export const socket = io();

export async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) {
    const { error } = await res.json().catch(() => ({}));
    throw new Error(error || `Request failed (${res.status})`);
  }
  if (res.status === 204) return null;
  return res.headers.get('content-type').includes('json') ? res.json() : res.text();
}
