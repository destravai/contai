import type { HTMLAttributes } from 'react';
import styles from './Card.module.css';

interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: 'section' | 'div' | 'article';
  flat?: boolean;
}

export function Card({ as: Tag = 'section', flat = false, className, ...rest }: CardProps) {
  return (
    <Tag
      className={[styles.card, flat && styles.flat, className].filter(Boolean).join(' ')}
      {...rest}
    />
  );
}
