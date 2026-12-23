import {
  BookOpen,
  Building2,
  Car,
  Clock,
  Flag,
  Home,
  IdCard,
  Medal,
  Package,
  Plug,
  Settings,
  Shield,
  Trophy,
  Wrench,
} from 'lucide-react';

const SECTION_ICONS = {
  vehiculos: Car,
  modificaciones: Wrench,
  inventario: Package,
  'catalogo-publico': BookOpen,
  tiempos: Clock,
  circuitos: Flag,
  apps: Plug,
  competiciones: Trophy,
  ligas: Medal,
  clubes: Building2,
  'ficha-publica': IdCard,
  inicio: Home,
  configuracion: Settings,
  'catalogo-admin': Shield,
};

export const getHelpSectionIcon = (id) => SECTION_ICONS[id] || BookOpen;
