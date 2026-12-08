import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

const TONES: Record<NoticeTone, { className: string; Icon: LucideIcon }> = {
  info: { className: 'border-outline-variant bg-white text-on-surface-variant', Icon: Info },
  success: { className: 'border-transparent bg-success-container text-success', Icon: CircleCheck },
  warning: { className: 'border-transparent bg-warning-container text-warning', Icon: TriangleAlert },
  error: { className: 'border-transparent bg-error-container text-error', Icon: CircleAlert },
};

type NoticeProps = {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
};

export function Notice({ tone = 'info', title, children, action, className }: NoticeProps) {
  const { className: toneClassName, Icon } = TONES[tone];

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-control border px-4 py-3 text-sm', toneClassName, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="leading-relaxed">{children}</div>}
        {action && <div className="pt-1.5">{action}</div>}
      </div>
    </div>
  );
}
