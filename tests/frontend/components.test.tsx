import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/lib/auth';
import { I18nProvider } from '@/lib/i18n';
import { ThemeProvider } from '@/lib/theme';
import { ToastProvider } from '@/components/ui';
import Login from '@/pages/Login';
import FilterBuilder from '@/components/FilterBuilder';
import DataTable from '@/components/DataTable';

function wrap(ui: React.ReactElement) {
  return render(
    <MemoryRouter>
      <I18nProvider><ThemeProvider><ToastProvider><AuthProvider>{ui}</AuthProvider></ToastProvider></ThemeProvider></I18nProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('Login page', () => {
  it('renders in Arabic RTL by default and switches to English', () => {
    wrap(<Login />);
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByRole('button', { name: 'دخول' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('English'));
    expect(document.documentElement.dir).toBe('ltr');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows the API error message on invalid credentials', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ detail: 'invalid_credentials' }), { status: 401, headers: { 'content-type': 'application/json' } }));
    wrap(<Login />);
    fireEvent.change(screen.getByLabelText('اسم المستخدم'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'y' } });
    fireEvent.click(screen.getByRole('button', { name: 'دخول' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('اسم المستخدم أو كلمة المرور غير صحيحة'));
  });

  it('stores the session after a successful login', async () => {
    const token = `h.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.s`;
    const session = { access_token: token, user: { id: 1, username: 'admin' }, organizations: [{ id: 1, name: 'Org', sector: 'general', role: 'admin' }], current_org: { id: 1, name: 'Org', sector: 'general', role: 'admin' }, role: 'admin', permissions: ['dashboard.view'] };
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(session), { status: 200, headers: { 'content-type': 'application/json' } }));
    wrap(<Login />);
    fireEvent.change(screen.getByLabelText('اسم المستخدم'), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'دخول' }));
    await waitFor(() => expect(localStorage.getItem('idash.session')).toContain(token));
    expect(spy.mock.calls[0][0]).toContain('/api/auth/login');
  });
});

describe('FilterBuilder', () => {
  it('adds a filter row with type-specific operators', () => {
    const onChange = vi.fn();
    wrap(<FilterBuilder columns={[{ name: 'amount', dtype: 'numeric' }]} value={[]} onChange={onChange} />);
    fireEvent.click(screen.getByText('إضافة فلتر'));
    expect(onChange).toHaveBeenCalledWith([{ field: 'amount', op: 'eq', value: '' }]);
  });
});

describe('DataTable', () => {
  it('renders rows and paginates', () => {
    const onPage = vi.fn();
    wrap(<DataTable columns={[{ key: 'a', label: 'A' }]} rows={[{ a: 1 }, { a: 2 }]} page={1} pageSize={2} total={5} onPage={onPage} />);
    expect(screen.getByText('2')).toBeInTheDocument();
    fireEvent.click(screen.getByText('التالي'));
    expect(onPage).toHaveBeenCalledWith(2);
  });
});
