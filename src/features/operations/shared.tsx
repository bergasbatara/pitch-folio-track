import { useQuery, useMutation } from "@tanstack/react-query";
import { MainLayout } from "@/components/layout/MainLayout";
import { useCompanyProfile } from "@/features/onboarding";
import { withCsrf } from "@/shared/lib/csrf";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import type { ReactNode } from "react";

export type Scope = {
  id: string;
  name: string;
  address?: string;
  role?: string;
};
export const money = (n: number) =>
  (n < 0 ? "-" : "") + "Rp " + Math.abs(n).toLocaleString("id-ID");
export const field =
  "block w-full min-w-0 max-w-full rounded-md border bg-background p-2 text-sm";
export const panel = "rounded-xl border bg-card p-4 space-y-3";
export function Operations({
  title,
  children,
}: {
  title: string;
  children: (company: Scope) => ReactNode;
}) {
  const { company, error } = useCompanyProfile();
  return (
    <MainLayout>
      <div key={company?.id} className="space-y-5">
        <h1 className="page-title">{title}</h1>
        {company?.id ? (
          children(company)
        ) : (
          <p role="status">{error || "Memuat perusahaan…"}</p>
        )}
      </div>
    </MainLayout>
  );
}
async function api<T>(
  id: string,
  path: string,
  signal?: AbortSignal,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(
    (import.meta.env.VITE_API_URL ?? "http://localhost:3000") +
      "/companies/" +
      id +
      "/operations/" +
      path,
    withCsrf({
      method,
      signal,
      credentials: "include",
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: JSON.stringify(body),
    }),
  );
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      response.status === 403
        ? "Hanya pemilik perusahaan yang dapat menyimpan perubahan."
        : String(result.message || "Permintaan gagal"),
    );
  return result;
}
export function useOperation<T>(id: string, path: string) {
  const { toast } = useToast();
  const query = useQuery({
    queryKey: ["operations", id, path],
    queryFn: ({ signal }) => api<T>(id, path, signal),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: ({
      suffix = "",
      body,
      remove,
    }: {
      suffix?: string;
      body?: unknown;
      remove?: boolean;
    }) => api(id, path + suffix, undefined, remove ? "DELETE" : "POST", body),
    onSuccess: async () => {
      await query.refetch();
      toast({ title: "Perubahan tersimpan" });
    },
    onError: async (e) => {
      toast({
        title: "Tidak dapat menyimpan",
        description: e.message,
        variant: "destructive",
      });
      await query.refetch();
    },
  });
  const status = query.isError ? (
    <div role="alert">
      Gagal memuat data.{" "}
      <Button variant="outline" onClick={() => query.refetch()}>
        Coba lagi
      </Button>
    </div>
  ) : !query.data ? (
    <p role="status">Memuat data…</p>
  ) : null;
  return {
    data: query.data,
    status,
    save: mutation.mutate,
    busy: mutation.isPending || query.isFetching,
    refresh: query.refetch,
  };
}
