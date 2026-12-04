'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createBrowserApi, type BrowserApi } from '../client/api';

const CHANNEL = 'workspace-auth';
const STORAGE_KEY = 'workspace-auth-epoch';

export type LocalNavigationTarget =
  '/login' | '/account' | '/organizations' | `/organizations/${string}`;

function safeLocalTarget(target: LocalNavigationTarget): boolean {
  if (['/login', '/account', '/organizations'].includes(target)) return true;
  const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
  return new RegExp(
    `^/organizations/${uuid}(?:/members|/teams/${uuid}|/projects(?:/${uuid})?|/tasks(?:/${uuid})?|/billing|/dashboard|/admin|/audit)?$`,
  ).test(target);
}

interface ApplicationContext {
  api: BrowserApi;
  invalidate: () => void;
  navigate: (target: LocalNavigationTarget, announce?: boolean) => void;
}

const Context = createContext<ApplicationContext | null>(null);

function hidePrivateContent() {
  document.querySelectorAll<HTMLElement>('[data-private-content]').forEach((element) => {
    element.hidden = true;
  });
}

export function ApplicationProvider({ children }: { children: ReactNode }) {
  const [api] = useState(createBrowserApi);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false },
          mutations: { retry: false },
        },
      }),
  );
  const channel = useRef<BroadcastChannel | null>(null);
  const navigating = useRef(false);

  const invalidate = useCallback(() => {
    hidePrivateContent();
    api.cancelAll();
    void queryClient.cancelQueries();
    queryClient.clear();
  }, [api, queryClient]);

  const navigate = useCallback(
    (target: LocalNavigationTarget, announce = false) => {
      if (!safeLocalTarget(target)) throw new Error('Unsupported local navigation target');
      if (navigating.current) return;
      navigating.current = true;
      invalidate();
      if (announce) {
        channel.current?.postMessage({ type: 'session-changed' });
        try {
          localStorage.setItem(STORAGE_KEY, `${Date.now()}-${Math.random()}`);
        } catch {
          /* Storage is optional; no private data is persisted. */
        }
      }
      window.location.replace(target);
    },
    [invalidate],
  );

  useEffect(() => {
    const changed = () => navigate('/account');
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel(CHANNEL);
      channel.current.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (
          typeof event.data === 'object' &&
          event.data !== null &&
          'type' in event.data &&
          event.data.type === 'session-changed'
        )
          changed();
      });
    }
    const storage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) changed();
    };
    window.addEventListener('storage', storage);
    return () => {
      channel.current?.close();
      channel.current = null;
      window.removeEventListener('storage', storage);
    };
  }, [api, navigate, queryClient]);

  const context = useMemo(() => ({ api, invalidate, navigate }), [api, invalidate, navigate]);
  return (
    <QueryClientProvider client={queryClient}>
      <Context.Provider value={context}>{children}</Context.Provider>
    </QueryClientProvider>
  );
}

export function useApplication(): ApplicationContext {
  const value = useContext(Context);
  if (!value) throw new Error('Application provider is missing');
  return value;
}
