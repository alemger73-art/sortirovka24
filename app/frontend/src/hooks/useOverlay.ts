/** A sheet or a full-screen card kept in the address (`?sheet=time`), so the phone's «назад» closes it instead of leaving the page. */
import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export function useOverlay(param: string): [string | null, (value: string) => void, () => void] {
  const { search, hash, state } = useLocation();
  const navigate = useNavigate();
  const value = new URLSearchParams(search).get(param);
  const at = useCallback((next: string | null) => {
    const params = new URLSearchParams(search);
    if (next === null) params.delete(param); else params.set(param, next);
    return { search: params.toString(), hash };
  }, [search, hash, param]);

  const open = useCallback((next: string) => navigate(at(next), { state: { overlay: param }, preventScrollReset: true }), [navigate, at, param]);
  const close = useCallback(() => {
    if ((state as { overlay?: string } | null)?.overlay === param) navigate(-1);
    else navigate(at(null), { replace: true, preventScrollReset: true });
  }, [navigate, at, state, param]);
  return [value, open, close];
}
