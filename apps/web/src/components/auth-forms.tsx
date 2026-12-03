'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { formError, isCancelled } from '../client/api';
import { useApplication } from './application-provider';
import { FormField, FormMessage } from './auth-page';

const email = z.string().trim().email('Enter a valid email address.').max(254).toLowerCase();
const newPassword = z
  .string()
  .min(15, 'Use at least 15 characters.')
  .max(128, 'Use no more than 128 characters.');
const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password.').max(128),
});
const registrationSchema = z.object({
  displayName: z.string().trim().min(1, 'Enter your display name.').max(100),
  email,
  password: newPassword,
});
const recoverySchema = z.object({ email });
const resetSchema = z.object({ password: newPassword });

export function useFragmentToken() {
  const [store] = useState(() => {
    const empty = { token: '', ready: false };
    let snapshot = empty;
    let initialized = false;
    return {
      getSnapshot: () => snapshot,
      getServerSnapshot: () => empty,
      subscribe(changed: () => void) {
        const capture = () => {
          const value = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
          snapshot = { token: value.length <= 256 ? value : '', ready: true };
          history.replaceState(
            history.state,
            '',
            `${window.location.pathname}${window.location.search}`,
          );
          changed();
        };
        if (!initialized) {
          initialized = true;
          capture();
        }
        window.addEventListener('hashchange', capture);
        return () => window.removeEventListener('hashchange', capture);
      },
    };
  });
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}

export function LoginForm() {
  const { api, navigate } = useApplication();
  useEffect(() => {
    const controller = new AbortController();
    // A login notification may arrive while this document's JavaScript is
    // still loading. Ask Nest for the current identity on hydration as well.
    void api
      .get<{ id: string; publicSessionId: string }>('/me', controller.signal)
      .then((identity) => {
        if (typeof identity.id === 'string' && typeof identity.publicSessionId === 'string')
          navigate('/account');
      })
      .catch(() => {
        /* An unauthenticated or unavailable session leaves the public form usable. */
      });
    return () => controller.abort();
  }, [api, navigate]);
  const [failure, setFailure] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(loginSchema) });
  const submit = handleSubmit(async (values) => {
    setFailure('');
    try {
      await api.mutate('/auth/login', 'POST', values);
      navigate('/account', true);
    } catch (error) {
      if (!isCancelled(error)) setFailure(formError(error));
    }
  });
  return (
    <>
      <form onSubmit={submit} noValidate aria-busy={isSubmitting}>
        <FormField
          id="login-email"
          label="Email"
          type="email"
          autoComplete="username"
          required
          {...register('email')}
          error={errors.email?.message}
        />
        <FormField
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          {...register('password')}
          error={errors.password?.message}
        />
        {failure ? <FormMessage error>{failure}</FormMessage> : null}
        <button className="primary-button" type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <div className="auth-links">
        <a href="/forgot-password">Forgot your password?</a>
        <a href="/register">Create an account</a>
      </div>
    </>
  );
}

export function RegisterForm() {
  const { api } = useApplication();
  const [failure, setFailure] = useState('');
  const [complete, setComplete] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(registrationSchema) });
  const submit = handleSubmit(async (values) => {
    setFailure('');
    try {
      await api.mutate('/auth/register', 'POST', values);
      reset();
      setComplete(true);
    } catch (error) {
      if (!isCancelled(error)) setFailure(formError(error));
    }
  });
  return (
    <>
      {complete ? (
        <FormMessage>
          If this address can be registered, check your email for a verification link.
        </FormMessage>
      ) : (
        <form onSubmit={submit} noValidate aria-busy={isSubmitting}>
          <FormField
            id="register-name"
            label="Display name"
            autoComplete="nickname"
            required
            maxLength={100}
            {...register('displayName')}
            error={errors.displayName?.message}
          />
          <FormField
            id="register-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            {...register('email')}
            error={errors.email?.message}
          />
          <FormField
            id="register-password"
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            help="Use 15–128 characters. Spaces and password managers are welcome."
            {...register('password')}
            error={errors.password?.message}
          />
          {failure ? <FormMessage error>{failure}</FormMessage> : null}
          <button className="primary-button" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Creating account…' : 'Create account'}
          </button>
        </form>
      )}
      <p className="auth-footer">
        Already registered? <a href="/login">Sign in</a>
      </p>
    </>
  );
}

export function ForgotPasswordForm() {
  const { api } = useApplication();
  const [failure, setFailure] = useState('');
  const [complete, setComplete] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(recoverySchema) });
  const submit = handleSubmit(async (values) => {
    setFailure('');
    try {
      await api.mutate('/auth/forgot-password', 'POST', values);
      setComplete(true);
    } catch (error) {
      if (!isCancelled(error)) setFailure(formError(error));
    }
  });
  return (
    <>
      {complete ? (
        <FormMessage>
          If an account exists, we’ve sent password reset instructions. Check your email.
        </FormMessage>
      ) : (
        <form onSubmit={submit} noValidate aria-busy={isSubmitting}>
          <FormField
            id="forgot-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            {...register('email')}
            error={errors.email?.message}
          />
          {failure ? <FormMessage error>{failure}</FormMessage> : null}
          <button className="primary-button" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
      <p className="auth-footer">
        <a href="/login">Back to sign in</a>
      </p>
    </>
  );
}

export function VerifyEmailPanel() {
  const { api } = useApplication();
  const { token, ready } = useFragmentToken();
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [failure, setFailure] = useState('');
  const verify = async () => {
    if (!token || busy) return;
    setBusy(true);
    setFailure('');
    try {
      await api.mutate('/auth/verify-email', 'POST', { token });
      setComplete(true);
    } catch (error) {
      if (!isCancelled(error)) setFailure(formError(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {complete ? (
        <FormMessage>Email verified. You can now sign in.</FormMessage>
      ) : (
        <>
          {ready && !token ? (
            <FormMessage>Open the verification link from your email to continue.</FormMessage>
          ) : (
            <p className="field-help">
              Confirm this request when you are ready. Opening this page alone does not verify your
              email.
            </p>
          )}
          {failure ? <FormMessage error>{failure}</FormMessage> : null}
          <button
            className="primary-button"
            type="button"
            disabled={!token || busy}
            onClick={() => void verify()}
          >
            {busy ? 'Verifying…' : 'Verify email'}
          </button>
        </>
      )}
      <p className="auth-footer">
        <a href="/login">Back to sign in</a>
      </p>
    </>
  );
}

export function ResetPasswordForm() {
  const { api, navigate } = useApplication();
  const { token, ready } = useFragmentToken();
  const [failure, setFailure] = useState('');
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(resetSchema) });
  const submit = handleSubmit(async ({ password }) => {
    if (!token) return;
    setFailure('');
    try {
      await api.mutate('/auth/reset-password', 'POST', { token, password });
      reset();
      navigate('/login', true);
    } catch (error) {
      if (!isCancelled(error)) setFailure(formError(error));
    }
  });
  return (
    <>
      {ready && !token ? (
        <FormMessage>
          Open the reset link from your email before choosing a new password.
        </FormMessage>
      ) : null}
      <form onSubmit={submit} noValidate aria-busy={isSubmitting}>
        <FormField
          id="reset-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          help="Use 15–128 characters. Your existing sessions will be signed out."
          {...register('password')}
          error={errors.password?.message}
        />
        {failure ? <FormMessage error>{failure}</FormMessage> : null}
        <button className="primary-button" type="submit" disabled={!token || isSubmitting}>
          {isSubmitting ? 'Updating…' : 'Update password'}
        </button>
      </form>
      <p className="auth-footer">
        <a href="/forgot-password">Request a new reset link</a>
      </p>
    </>
  );
}
