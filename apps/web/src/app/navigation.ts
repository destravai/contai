import { ArrowLeftRight, Home, PiggyBank, Settings, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

/**
 * Somente telas que já funcionam entram na navegação.
 * Cada etapa do backlog adiciona seus itens aqui.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Início', icon: Home },
  { to: '/lancamentos', label: 'Lançamentos', icon: ArrowLeftRight },
  { to: '/planejamento', label: 'Planejamento', icon: PiggyBank },
  { to: '/configuracoes', label: 'Ajustes', icon: Settings },
];
