import { useCallback, useEffect, useState } from 'react';
import { CashMovement, JournalEntry, JournalFormData } from '../types';
import { useAsyncStatus } from '@/shared/hooks/useAsyncStatus';
import { withCsrf } from '@/shared/lib/csrf';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

export function useJournals(companyId?: string) {
  const [loadError, setLoadError] = useState<string | null>(null);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const { isLoading, isMutating, error, runLoad, runMutate } = useAsyncStatus();

  useEffect(() => {
    const load = async () => {
      if (!companyId) return;
      await runLoad(async () => {
        const data = await fetchJson<JournalEntry[]>(`/companies/${companyId}/journals`, {
          method: 'GET',
        });
        setEntries(data);
        setLoadError(null);
      });
    };
    void load().catch(err => setLoadError(err instanceof Error ? err.message : "Gagal memuat jurnal"));
  }, [companyId, runLoad]);

  const postCash = useCallback(async (data: CashMovement) => {
    if (!companyId) throw new Error('Perusahaan belum dipilih');
    const created = await runMutate(() => fetchJson<JournalEntry>(`/companies/${companyId}/journals/cash`, {
      method: 'POST', body: JSON.stringify(data),
    }));
    setEntries(prev => [created, ...prev.filter(entry => entry.id !== created.id)]);
    return created;
  }, [companyId, runMutate]);

  const addEntry = useCallback(async (data: JournalFormData) => {
    if (!companyId) throw new Error('Perusahaan belum dipilih');
    const created = await runMutate(async () => {
      return fetchJson<JournalEntry>(`/companies/${companyId}/journals`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
    });
    setEntries((prev) => [created, ...prev]);
    return created;
  }, [companyId, runMutate]);

  const updateEntry = useCallback(async (id: string, data: JournalFormData) => {
    if (!companyId) throw new Error('Perusahaan belum dipilih');
    const updated = await runMutate(async () => {
      return fetchJson<JournalEntry>(`/companies/${companyId}/journals/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
    });
    setEntries((prev) => prev.map((e) => (e.id === id ? updated : e)));
    return updated;
  }, [companyId, runMutate]);

  const deleteEntry = useCallback(async (id: string) => {
    if (!companyId) throw new Error('Perusahaan belum dipilih');
    const previous = entries;
    await runMutate(async () => {
      await fetchJson(`/companies/${companyId}/journals/${id}`, {
        method: 'DELETE',
      });
    }, {
      apply: () => setEntries((prev) => prev.filter((e) => e.id !== id)),
      rollback: () => setEntries(previous),
    });
  }, [companyId, entries, runMutate]);

  const reverseEntry = useCallback(async (id: string) => {
    if (!companyId) throw new Error('Perusahaan belum dipilih');
    const created = await runMutate(async () => {
      return fetchJson<JournalEntry>(`/companies/${companyId}/journals/${id}/reverse`, {
        method: 'POST',
      });
    });
    setEntries((prev) => [created, ...prev]);
    return created;
  }, [companyId, runMutate]);

  return { entries, loadError, postCash, isLoading, isMutating, error, addEntry, updateEntry, deleteEntry, reverseEntry };
}

const fetchJson = async <T,>(path: string, options: RequestInit): Promise<T> => {
  const response = await fetch(`${API_URL}${path}`, {
    ...withCsrf({
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
    }),
    credentials: 'include',
  });
  if (!response.ok) {
    let message = 'Permintaan jurnal gagal';
    try { const body = await response.json(); message = body.message ?? message; } catch {}
    throw new Error(message);
  }
  return response.json() as Promise<T>;
};
