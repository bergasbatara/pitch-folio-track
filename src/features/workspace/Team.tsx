import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Navigate, Link } from "react-router-dom";
import { useAuth } from "@/features/auth";
import Login from "@/features/auth/pages/Login";
import { useCompanyProfile } from "@/features/onboarding";
import { MainLayout } from "@/components/layout/MainLayout";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { field, panel } from "../operations/shared";
import { request } from "./api";
import { labels } from "./roles";

export function Invitation() {
  const { user, isLoading } = useAuth();
  const token = window.location.hash.slice(1);
  const accept = useMutation({
    mutationFn: () => request("/accept-invitation", "POST", { token }),
    onSuccess: () => window.location.replace("/"),
  });
  if (isLoading) return <p>Memuat…</p>;
  if (!/^[\w-]{43}$/.test(token))
    return (
      <p>
        Tautan tidak valid. <Link to="/">Kembali</Link>
      </p>
    );
  if (!user) return <Login destination={"/undangan#" + token} />;
  return (
    <main className="mx-auto max-w-md p-6 space-y-4">
      <h1 className="page-title">Undangan tim</h1>
      <p>
        Terima undangan sebagai {user.email} dan buka perusahaan yang mengundang
        Anda?
      </p>
      {accept.error && <p role="alert">{accept.error.message}</p>}
      <Button disabled={accept.isPending} onClick={() => accept.mutate()}>
        Terima undangan
      </Button>{" "}
      <Link to="/">Batal</Link>
    </main>
  );
}
type Membership = { company: { id: string; name: string }; role: string };
type Member = {
  role: string;
  user: { id: string; name: string; email: string };
};
type Invite = { id: string; role: string; email: string; expiresAt: string };
const options = Object.entries(labels)
  .filter(([role]) => !["admin", "owner"].includes(role))
  .map(([role, name]) => (
    <option key={role} value={role}>
      {name}
    </option>
  ));
export default function Team() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <p>Memuat…</p>;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <MainLayout>
      <Management userId={user.id} />
    </MainLayout>
  );
}
function Management({ userId }: { userId: string }) {
  const { company, isLoading } = useCompanyProfile();
  const id = company?.id,
    owner = company?.role === "owner";
  const [url, setUrl] = useState("");
  const companies = useQuery({
    queryKey: ["companies", userId],
    queryFn: () => request<Membership[]>(""),
  });
  const team = useQuery({
    queryKey: ["team", userId, id],
    enabled: !!id && owner,
    queryFn: () =>
      Promise.all([
        request<Member[]>("/" + id + "/members"),
        request<Invite[]>("/" + id + "/invitations"),
      ]),
  });
  const change = useMutation({
    mutationFn: async ({
      path,
      method,
      body,
    }: {
      path: string;
      method: string;
      body?: unknown;
    }) => {
      setUrl("");
      const result = await request<{ token?: string }>(path, method, body);
      if (path.endsWith("/select")) {
        window.location.assign("/");
        return;
      }
      if (result.token) setUrl(location.origin + "/undangan#" + result.token);
      await team.refetch();
    },
  });
  const busy = change.isPending;
  return (
    <div className="space-y-5">
      <h1 className="page-title">Tim dan perusahaan</h1>
      {change.error && (
        <p role="alert" className="text-destructive">
          {change.error.message}
        </p>
      )}
      {(companies.isError || team.isError) && (
        <p role="alert">Gagal memuat akses perusahaan.</p>
      )}
      <div className={panel}>
        {(isLoading || companies.isLoading) && "Memuat…"}
        {companies.data?.map((m) => (
          <div
            key={m.company.id}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              {m.company.name} · {labels[m.role]}
            </span>
            <Button
              variant="outline"
              disabled={busy || m.company.id === id}
              onClick={() =>
                change.mutate({
                  path: "/" + m.company.id + "/select",
                  method: "POST",
                })
              }
            >
              {m.company.id === id ? "Aktif" : "Buka"}
            </Button>
          </div>
        ))}
      </div>
      {owner && (
        <>
          <form
            className={panel}
            onSubmit={(e) => {
              e.preventDefault();
              change.mutate({
                path: "/" + id + "/invitations",
                method: "POST",
                body: Object.fromEntries(new FormData(e.currentTarget)),
              });
            }}
          >
            <h2 className="font-semibold">Undang anggota</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <label>
                Email
                <Input type="email" required name="email" />
              </label>
              <label>
                Peran
                <select name="role" className={field} defaultValue="member">
                  {options}
                </select>
              </label>
            </div>
            <p className="text-sm text-muted-foreground">
              Akuntan mengelola transaksi dan jurnal. Kasir mencatat penjualan
              dan pembayaran piutang. Admin penjualan mengelola pelanggan dan
              mencatat penjualan. Staf gudang menambah produk dan melihat stok.
              Pembaca hanya melihat data.
            </p>
            <Button disabled={busy}>Buat tautan undangan</Button>
            <p className="text-sm">
              Bagikan tautan secara pribadi. Berlaku 72 jam untuk email tujuan.
              Membuat tautan baru membatalkan tautan sebelumnya.
            </p>
            {url && (
              <Input
                aria-label="Tautan undangan"
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
              />
            )}
          </form>
          <div className={panel}>
            <h2 className="font-semibold">Anggota</h2>
            {team.data?.[0].map(({ user, role }) => (
              <div
                key={user.id}
                className="flex flex-wrap items-center gap-3 border-t pt-3"
              >
                <span className="flex-1 break-all">
                  {user.name} · {user.email}
                </span>
                {role === "owner" ? (
                  "Pemilik"
                ) : (
                  <>
                    <select
                      className={field + " sm:w-52"}
                      aria-label={"Peran " + user.email}
                      disabled={busy}
                      value={role}
                      onChange={(e) => {
                        if (confirm("Ubah akses " + user.email + "?"))
                          change.mutate({
                            path: "/" + id + "/members/" + user.id,
                            method: "PATCH",
                            body: { role: e.target.value },
                          });
                      }}
                    >
                      {role === "admin" && (
                        <option value="admin">{labels.admin}</option>
                      )}
                      {options}
                    </select>
                    <Button
                      disabled={busy}
                      variant="outline"
                      onClick={() => {
                        if (confirm("Cabut akses " + user.email + "?"))
                          change.mutate({
                            path: "/" + id + "/members/" + user.id,
                            method: "DELETE",
                          });
                      }}
                    >
                      Cabut akses
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
          <div className={panel}>
            <h2 className="font-semibold">Undangan</h2>
            {team.data?.[1].map((i) => (
              <div key={i.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {i.email} · {labels[i.role]} · hingga{" "}
                  {new Date(i.expiresAt).toLocaleString("id-ID")}
                </span>
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() =>
                    change.mutate({
                      path: "/" + id + "/invitations/" + i.id,
                      method: "DELETE",
                    })
                  }
                >
                  Batalkan
                </Button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
