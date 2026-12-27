import { render, fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import Login from './Login';
import { RegisterPage } from './Register';

const { register, login, toast } = vi.hoisted(() => ({register:vi.fn(),login:vi.fn(),toast:vi.fn()}));
vi.mock('../contexts/AuthContext', () => ({useAuth: () => ({register,login})}));
vi.mock('@/features/onboarding', () => ({useOnboarding: () => ({resetOnboarding:vi.fn()})}));
vi.mock('@/components/ui/use-toast', () => ({useToast: () => ({toast})}));

it('toggles the password without submitting the login form', () => {
  render(<MemoryRouter><Login/></MemoryRouter>);
  const input = screen.getByLabelText('Kata sandi');
  expect(input).toHaveAttribute('type','password');
  fireEvent.click(screen.getByRole('button',{name:'Tampilkan kata sandi'}));
  expect(input).toHaveAttribute('type','text');
  fireEvent.click(screen.getByRole('button',{name:'Sembunyikan kata sandi'}));
  expect(input).toHaveAttribute('type','password');
  expect(login).not.toHaveBeenCalled();
});

it('opens registration on the shared form and rejects mismatched confirmation', () => {
  render(<MemoryRouter><RegisterPage/></MemoryRouter>);
  expect(screen.getByRole('tab',{name:'Daftar'})).toHaveAttribute('aria-selected','true');
  for (const [label,value] of [['Nama','Uji'],['Email','uji@example.com'],['Kata sandi','Paket123!'],['Konfirmasi kata sandi','Paket456!']]) {
    fireEvent.change(screen.getByLabelText(label),{target:{value}});
  }
  fireEvent.click(screen.getByRole('button',{name:'Daftar'}));
  expect(register).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({description:'Konfirmasi kata sandi tidak cocok.'}));
});
