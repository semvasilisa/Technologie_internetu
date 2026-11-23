// Podstawowe komponenty interfejsu.
import { useId } from 'react';
import { CircleAlert, Database, FlaskConical, Info, Loader2, PlugZap, TriangleAlert, WifiOff } from 'lucide-react';

const cx = (...parts) => parts.filter(Boolean).join(' ');

export function Card({ title, subtitle, icon: Icon, actions, children, className, bodyClass, flush = false, ...rest }) {
  return (
    <section className={cx('card', className)} {...rest}>
      {(title || actions) && (
        <header className="card-header">
          <div className="card-header-main">
            {title && (
              <h2 className="card-title">
                {Icon && <Icon size={16} className="subtle" />}
                {title}
              </h2>
            )}
            {subtitle && <p className="card-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      <div className={cx('card-body', flush && 'flush', bodyClass)}>{children}</div>
    </section>
  );
}

export function StatTile({ label, value, unit, icon: Icon, tone = 'accent', foot, children, loading }) {
  return (
    <div className={cx('card tile', `tone-${tone}`)}>
      <div className="tile-head">
        {Icon && (
          <span className="tile-icon">
            <Icon size={17} />
          </span>
        )}
        <span>{label}</span>
      </div>
      {loading ? (
        <div className="skeleton" style={{ height: 28, width: '60%' }} />
      ) : (
        <div className="tile-value">
          {value}
          {unit && <span className="tile-unit">{unit}</span>}
        </div>
      )}
      {children}
      {foot && <div className="tile-foot">{foot}</div>}
    </div>
  );
}

export function Badge({ tone = 'neutral', dot = false, children, title, className }) {
  return (
    <span className={cx('badge', `tone-${tone}`, className)} title={title}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

export function Button({ variant = 'secondary', size, icon: Icon, iconOnly = false, loading = false, children, className, ...rest }) {
  return (
    <button
      type="button"
      className={cx('btn', variant !== 'secondary' && `btn-${variant}`, size === 'sm' && 'btn-sm', iconOnly && 'btn-icon', className)}
      disabled={loading || rest.disabled}
      {...rest}
    >
      {loading ? <Loader2 size={size === 'sm' ? 14 : 16} className="spin" /> : Icon && <Icon size={size === 'sm' ? 14 : 16} />}
      {!iconOnly && children}
    </button>
  );
}

export function Toggle({ checked, onChange, label, disabled, tone, id }) {
  const autoId = useId();
  return (
    <label className={cx('toggle', tone)} htmlFor={id ?? autoId}>
      <input id={id ?? autoId} type="checkbox" checked={Boolean(checked)} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
      <span className="toggle-track" />
      {label && <span className="toggle-label">{label}</span>}
    </label>
  );
}

export function Slider({ value, min = 0, max = 100, step = 1, onChange, onCommit, format, className, disabled, label }) {
  const fill = `${((value - min) / (max - min)) * 100}%`;
  const commit = (e) => onCommit?.(Number(e.target.value));
  return (
    <div className="slider-row">
      <input
        type="range"
        className={cx('slider', className)}
        style={{ '--fill': fill }}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange?.(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
      />
      <span className="slider-value">{format ? format(value) : value}</span>
    </div>
  );
}

export function Field({ label, hint, error, children, className, htmlFor }) {
  return (
    <div className={cx('field', className)}>
      {label && (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
        </label>
      )}
      {children}
      {error ? <span className="field-error">{error}</span> : hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

export function Select({ value, onChange, options, className, ...rest }) {
  return (
    <select className={cx('select', className)} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented({ value, onChange, options, size }) {
  return (
    <div className="tabs" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          className={cx('tab', value === o.value && 'active')}
          onClick={() => onChange(o.value)}
          style={size === 'sm' ? { height: 26, fontSize: 12.5 } : undefined}
        >
          {o.icon && <o.icon size={14} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function LineTabs({ value, onChange, options }) {
  return (
    <div className="tabs-line" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} className={cx('tab-line', value === o.value && 'active')} onClick={() => onChange(o.value)}>
          {o.icon && <o.icon size={16} />}
          {o.label}
          {o.count !== undefined && <Badge>{o.count}</Badge>}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon = Info, title, children, action }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={20} />
      </span>
      {title && <h3>{title}</h3>}
      {children && <div>{children}</div>}
      {action}
    </div>
  );
}

export function Callout({ tone = 'info', icon: Icon = Info, title, children, className }) {
  return (
    <div className={cx('callout', `tone-${tone}`, className)}>
      <Icon size={18} />
      <div>
        {title && <div className="callout-title">{title}</div>}
        {children}
      </div>
    </div>
  );
}

export function Skeleton({ height = 16, width = '100%', style }) {
  return <div className="skeleton" style={{ height, width, ...style }} />;
}

const REASONS = {
  mode: 'Włączony tryb demo (Ustawienia).',
  missing: 'Backend nie ma jeszcze tego endpointu – pokazano dane przykładowe.',
  offline: 'Backend nie odpowiada – pokazano dane przykładowe.',
  error: 'Backend zwrócił błąd – pokazano dane przykładowe.',
};

// Znacznik „skąd są dane” przy kartach i widokach.
export function SourceBadge({ source, reason }) {
  if (!source) return null;
  if (source === 'backend')
    return (
      <Badge tone="success" dot title="Dane z backendu">
        Na żywo
      </Badge>
    );
  return (
    <Badge tone="warning" title={REASONS[reason] ?? 'Dane przykładowe'}>
      <FlaskConical size={12} />
      Dane demo
    </Badge>
  );
}

// Obsługa stanów zapytania: ładowanie, błąd (np. brak endpointu w trybie „Tylko backend”), brak danych.
export function QueryState({ query, endpoint, owner, empty, emptyText = 'Brak danych w wybranym zakresie.', skeletonHeight = 220, children }) {
  if (query.loading && query.data === undefined) return <Skeleton height={skeletonHeight} />;
  if (query.error) {
    const err = query.error;
    if (err.missing)
      return (
        <EmptyState icon={PlugZap} title="Czeka na endpoint w backendzie">
          <p>
            Widok jest gotowy, ale backend nie udostępnia jeszcze <code>{endpoint ?? err.endpoint}</code>
            {owner && <> ({owner})</>}. Opis formatu odpowiedzi jest w pliku <code>API_KONTRAKT.md</code>. Do czasu wdrożenia
            można włączyć tryb „Automatyczny” lub „Demo” w Ustawieniach.
          </p>
        </EmptyState>
      );
    if (err.status === 401)
      return (
        <EmptyState icon={CircleAlert} title="Wymagany klucz API">
          <p>{err.message}. Klucz to wartość API_KEY z pliku .env backendu.</p>
        </EmptyState>
      );
    if (err.offline)
      return (
        <EmptyState icon={WifiOff} title="Brak połączenia z backendem">
          <p>{err.message}. Sprawdź adres API w Ustawieniach i czy serwer Express jest uruchomiony.</p>
        </EmptyState>
      );
    return (
      <EmptyState icon={CircleAlert} title="Backend zwrócił błąd">
        <p>
          {err.message}
          {err.status ? ` (HTTP ${err.status})` : ''}. Przy błędzie 500 sprawdź połączenie backendu z bazą MySQL.
        </p>
      </EmptyState>
    );
  }
  const isEmpty = empty ? empty(query.data) : Array.isArray(query.data) && query.data.length === 0;
  if (isEmpty)
    return (
      <EmptyState icon={Database} title="Brak danych">
        <p>{emptyText}</p>
      </EmptyState>
    );
  return children(query.data);
}

export function ProgressBar({ value, tone = 'accent' }) {
  return (
    <div className={cx('bar-track', `tone-${tone}`)}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function KeyValue({ items }) {
  return (
    <dl className="kv">
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k} style={{ display: 'contents' }}>
          <dt>{k}</dt>
          <dd title={typeof v === 'string' ? v : undefined}>{v ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

export { cx, TriangleAlert };
