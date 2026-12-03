import type { ComponentPropsWithRef, ReactNode } from 'react';

export function AuthPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-shell">
      <aside className="auth-intro" aria-label="Workspace introduction">
        <a className="wordmark" href="/">
          Workspace<span aria-hidden="true">↗</span>
        </a>
        <p className="eyebrow">A PLACE TO DO GOOD WORK</p>
        <h2>Keep your team’s work in focus.</h2>
        <p>
          One account for your organization’s workspace. Clear access, secure sessions and a little
          less noise.
        </p>
        <p className="demo-label">LOCAL DEMONSTRATION · SYNTHETIC DATA</p>
      </aside>
      <section className="auth-card" aria-labelledby="auth-title">
        <p className="eyebrow">ACCOUNT ACCESS</p>
        <h1 id="auth-title">{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </section>
    </main>
  );
}

type FieldProps = ComponentPropsWithRef<'input'> & {
  label: string;
  id: string;
  error?: string;
  help?: string;
};

export function FormField({ label, id, error, help, ...input }: FieldProps) {
  const describedBy = [help ? `${id}-help` : '', error ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <input
        {...input}
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy || undefined}
      />
      {help ? (
        <p className="field-help" id={`${id}-help`}>
          {help}
        </p>
      ) : null}
      {error ? (
        <p className="field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function FormMessage({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return (
    <p
      className={error ? 'form-message error-message' : 'form-message success-message'}
      role={error ? 'alert' : 'status'}
    >
      {children}
    </p>
  );
}
