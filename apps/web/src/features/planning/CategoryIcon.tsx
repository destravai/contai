import {
  AlertTriangle,
  Briefcase,
  CalendarCheck,
  Car,
  CreditCard,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  MoreHorizontal,
  PartyPopper,
  PawPrint,
  PlusCircle,
  Repeat,
  Scissors,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Tag,
  Utensils,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  'alert-triangle': AlertTriangle,
  briefcase: Briefcase,
  'calendar-check': CalendarCheck,
  car: Car,
  'credit-card': CreditCard,
  gift: Gift,
  'graduation-cap': GraduationCap,
  'heart-pulse': HeartPulse,
  home: Home,
  landmark: Landmark,
  'more-horizontal': MoreHorizontal,
  'party-popper': PartyPopper,
  'paw-print': PawPrint,
  'plus-circle': PlusCircle,
  repeat: Repeat,
  scissors: Scissors,
  'shopping-bag': ShoppingBag,
  'shopping-cart': ShoppingCart,
  sparkles: Sparkles,
  tag: Tag,
  utensils: Utensils,
};

export function CategoryIcon({
  icon,
  color,
  size = 18,
}: {
  icon: string;
  color: string;
  size?: number;
}) {
  const Icon = ICONS[icon] ?? Tag;
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-grid',
        placeItems: 'center',
        width: size + 18,
        height: size + 18,
        borderRadius: 12,
        flex: 'none',
        background: `color-mix(in srgb, ${color} 16%, transparent)`,
        color,
      }}
    >
      <Icon size={size} />
    </span>
  );
}
