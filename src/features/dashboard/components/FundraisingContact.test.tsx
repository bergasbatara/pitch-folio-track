import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FundraisingContact } from './FundraisingContact';

afterEach(() => vi.unstubAllEnvs());

it('opens a draft addressed to the configured fundraising mailbox', () => {
  vi.stubEnv('VITE_FUNDRAISING_EMAIL', ' tim+pendanaan@example.test ');
  render(<FundraisingContact />);

  const link = screen.getByRole('link', { name: 'Hubungi Tim Penggalangan Dana' });
  const destination = new URL(link.getAttribute('href')!);

  expect(destination.protocol).toBe('mailto:');
  expect(destination.pathname).toBe('tim+pendanaan@example.test');
  expect(destination.searchParams.get('subject')).toBe('Pertanyaan penggalangan dana - Asia Global Finansial');
});

it.each(['', 'kantor@example.test?bcc=lain@example.test'])(
  'hides the link when the value is missing or invalid (%s)',
  (value) => {
    vi.stubEnv('VITE_FUNDRAISING_EMAIL', value);
    render(<FundraisingContact />);

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  },
);
