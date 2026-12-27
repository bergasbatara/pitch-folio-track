import { withCsrf } from "@/shared/lib/csrf";
export async function request<T = unknown>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(
    (import.meta.env.VITE_API_URL ?? "http://localhost:3000") +
      "/companies" +
      path,
    withCsrf({
      method,
      credentials: "include",
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: JSON.stringify(body),
    }),
  );
  const result = await response.json();
  if (!response.ok) throw Error(String(result.message || "Permintaan gagal"));
  return result;
}
