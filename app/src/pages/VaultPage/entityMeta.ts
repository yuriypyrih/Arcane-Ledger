import {
  BookOpen,
  CalendarCheck,
  CalendarDays,
  FileText,
  Gem,
  Map as MapIcon,
  MapPin,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  User,
  UserRound,
  type LucideIcon
} from "lucide-react";
import type { VaultCanonStatus, VaultEntityType } from "../../api/vault";

type EntityMeta = { label: string; icon: LucideIcon; color: string };

/** Colors are mid-tone so they read on both the dark and light themes. */
export const ENTITY_META: Record<VaultEntityType, EntityMeta> = {
  note: { label: "Note", icon: FileText, color: "#8a94a6" },
  npc: { label: "NPC", icon: User, color: "#e08a4c" },
  location: { label: "Location", icon: MapPin, color: "#4fae76" },
  faction: { label: "Faction", icon: Shield, color: "#9a6bd6" },
  quest: { label: "Quest", icon: ScrollText, color: "#d6b14a" },
  session: { label: "Session", icon: CalendarDays, color: "#4f9ad6" },
  encounter: { label: "Encounter", icon: Swords, color: "#d65f5f" },
  item: { label: "Item", icon: Gem, color: "#3fb8b0" },
  deity: { label: "Deity", icon: Sparkles, color: "#d66fb0" },
  lore: { label: "Lore", icon: BookOpen, color: "#8fa83f" },
  pc: { label: "Player character", icon: UserRound, color: "#6f86e0" },
  daily: { label: "Daily note", icon: CalendarCheck, color: "#a0856a" },
  map: { label: "Map", icon: MapIcon, color: "#5fa3a3" }
};

export const CANON_META: Record<VaultCanonStatus, { label: string; color: string; hint: string }> = {
  canon: { label: "Canon", color: "#4fae76", hint: "Established in the campaign." },
  rumor: { label: "Rumor", color: "#d6b14a", hint: "Told in the world, not confirmed." },
  speculation: { label: "Speculation", color: "#4f9ad6", hint: "Possible; the GM has not decided." },
  secret: { label: "Secret", color: "#d65f5f", hint: "True, but hidden from the players." }
};

/** Colors for relationship kinds, shared by the ego graph and the full graph. */
export const RELATIONSHIP_COLORS: Record<string, string> = {
  ally: "#4fae76",
  enemy: "#d65f5f",
  family: "#9a6bd6",
  rival: "#e08a4c",
  employer: "#4f9ad6",
  employee: "#4f9ad6",
  servant: "#4f9ad6",
  master: "#4f9ad6",
  member: "#3fb8b0",
  "has-member": "#3fb8b0",
  leader: "#d6b14a",
  "led-by": "#d6b14a",
  "located-in": "#8fa83f",
  contains: "#8fa83f",
  owns: "#d66fb0",
  "owned-by": "#d66fb0",
  knows: "#8a94a6",
  custom: "#a0856a"
};

export function relationshipColor(type: string) {
  return RELATIONSHIP_COLORS[type] ?? "#8a94a6";
}

export const RELATIONSHIP_LABELS: Record<string, string> = {
  ally: "Ally of",
  enemy: "Enemy of",
  family: "Family of",
  rival: "Rival of",
  employer: "Employer of",
  employee: "Employee of",
  servant: "Servant of",
  master: "Master of",
  member: "Member of",
  "has-member": "Has member",
  leader: "Leader of",
  "led-by": "Led by",
  "located-in": "Located in",
  contains: "Contains",
  owns: "Owns",
  "owned-by": "Owned by",
  knows: "Knows",
  custom: "Related to"
};
