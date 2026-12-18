import {
  ArrowLeftRight,
  ChartColumnBig,
  Home,
  PiggyBank,
  Settings,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  /** Rótulo curto da barra inferior do celular (5 itens em ~360 px). */
  shortLabel?: string;
  icon: LucideIcon;
}

/**
 * Somente telas que já funcionam entram na navegação.
 * Cada etapa do backlog adiciona seus itens aqui.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Início', icon: Home },
  { to: '/painel', label: 'Painel', icon: ChartColumnBig },
  { to: '/lancamentos', label: 'Lançamentos', icon: ArrowLeftRight },
  { to: '/planejamento', label: 'Planejamento', shortLabel: 'Plano', icon: PiggyBank },
  { to: '/configuracoes', label: 'Ajustes', icon: Settings },
];
