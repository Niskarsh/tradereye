"use client";
import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { deleteCookie } from 'cookies-next';
import { decodeJwt } from '@/lib/live/time';
import { SERVER_TOKEN } from '@/lib/auth/serverToken';
import { useSession } from './SessionContext';

/**
 * The Dhan login, one place for the whole app. (28 Dec 2026) Signed in with Google, the server's own login is used and its
 * token never comes here: `token` is then only the marker SERVER_TOKEN, which the server swaps for the real one
 * (lib/live/guard.ts). Whether the server is logged in is asked every minute (/api/auth/dhan-token). Only when the server has none does a token made by hand on the Dhan login
 * page count; that one is kept in this browser's localStorage.
 */
interface AuthContextType {
  token: string;
  setToken: (token: string) => void;
  clearToken: () => void;
  isLoading: boolean;
  /** the token is the server's: nothing to log in to, and it must not be renewed or replaced from here */
  fromServer: boolean;
  /** why the server has none (or that it is logging in now) */
  serverNote: string;
  /** when Dhan says the token expires (ms), and whose it is (read from the token, not verified) */
  expiresAtMs?: number;
  clientId?: string;
}

const KEY = 'dhanToken';
const LEGACY_COOKIE = 'dhanTokenId';
const POLL_MS = 60_000, LOGIN_POLL_MS = 4000;
const AuthContext = createContext<AuthContextType | undefined>(undefined);

const read = (): string => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
const write = (t: string) => { try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* private mode */ } };
const expired = (t: string) => { const exp = decodeJwt(t)?.expMs; return !!exp && exp <= Date.now(); };

export function AuthProvider({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const [server, setServer] = useState<{ clientId?: string; expiresAtMs?: number } | null>(null);
  const [manual, setManual] = useState('');
  const [serverNote, setServerNote] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const askNow = useRef<() => void>(() => undefined);

  // the one made by hand (the backup)
  useEffect(() => {
    deleteCookie(LEGACY_COOKIE);
    document.documentElement.classList.add('dark');
    const take = () => { const t = read(); if (t && expired(t)) { write(''); setManual(''); } else setManual(t); };
    take();
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) take(); }; // other tabs logging in / out
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // the server's
  useEffect(() => {
    if (status === 'loading') return;
    if (status !== 'owner') { setServer(null); setIsLoading(false); return; }
    let gone = false, timer: ReturnType<typeof setTimeout> | undefined, asking = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      clearTimeout(timer);
      let next = POLL_MS;
      try {
        const r = await fetch('/api/auth/dhan-token', { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json() as { connected: boolean; clientId?: string; expiresAtMs?: number; loggingIn?: boolean; message?: string };
        if (gone) return;
        setServer((old) => (!j.connected ? null : old && old.expiresAtMs === j.expiresAtMs && old.clientId === j.clientId ? old : { clientId: j.clientId, expiresAtMs: j.expiresAtMs }));
        setServerNote(j.connected ? '' : j.loggingIn ? 'The server is logging in to Dhan…' : j.message ?? 'The server has no Dhan token.');
        if (j.loggingIn) next = LOGIN_POLL_MS;
        if (j.connected) write(''); // one token only: an old one made by hand is dropped, here and in the other tabs
      } catch { /* the server restarting (a deploy): what this page has stays, asked again soon */ next = 10_000; }
      finally { asking = false; if (!gone) { setIsLoading(false); timer = setTimeout(() => void ask(), next); } }
    };
    askNow.current = () => void ask();
    void ask();
    // back from the background (a phone stops timers there)
    const seen = () => { if (document.visibilityState === 'visible') void ask(); };
    document.addEventListener('visibilitychange', seen);
    return () => { gone = true; clearTimeout(timer); document.removeEventListener('visibilitychange', seen); };
  }, [status]);

  const token = server ? SERVER_TOKEN : manual;
  const mine = !server && manual ? decodeJwt(manual) : null;
  const exp = server ? server.expiresAtMs : mine?.expMs;
  // the moment it expires: the server is asked for the new one, one made by hand is dropped
  useEffect(() => {
    if (!exp) return;
    const end = () => { if (server) { setServer(null); askNow.current(); } else { write(''); setManual(''); } };
    const id = setTimeout(end, Math.max(0, Math.min(exp - Date.now(), 2_147_000_000)));
    return () => clearTimeout(id);
  }, [exp, server]);

  const setToken = useCallback((t: string) => { const v = t.trim(); write(v); setManual(v); askNow.current(); }, []);
  const clearToken = useCallback(() => { write(''); setManual(''); }, []);

  return (
    <AuthContext.Provider value={{ token, setToken, clearToken, isLoading, fromServer: !!server, serverNote, expiresAtMs: exp, clientId: server ? server.clientId : mine?.dhanClientId }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
