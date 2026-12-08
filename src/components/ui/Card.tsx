import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

const PADDING_CLASSES = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
} as const;

type CardProps = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'section' | 'article' | 'li';
  padding?: keyof typeof PADDING_CLASSES;
};

export function Card({ as: Tag = 'div', padding = 'md', className, ...props }: CardProps) {
  return (
    <Tag
      className={cn(
        'rounded-card border border-outline-variant bg-white shadow-card',
        PADDING_CLASSES[padding],
        className,
      )}
      {...props}
    />
  );
}

type CardHeaderProps = {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  as?: 'h2' | 'h3';
  id?: string;
  className?: string;
};

export function CardHeader({ title, description, actions, as: Heading = 'h2', id, className }: CardHeaderProps) {
  return (
    <div className={cn('mb-4 flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <Heading id={id} className="font-serif text-lg leading-snug text-primary">{title}</Heading>
        {description && <p className="mt-1 text-sm leading-relaxed text-on-surface-variant">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
