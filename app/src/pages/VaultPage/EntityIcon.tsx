import { ENTITY_META } from "./entityMeta";
import type { VaultEntityType } from "../../api/vault";

export function EntityIcon({ type, size = 14 }: { type: VaultEntityType; size?: number }) {
  const meta = ENTITY_META[type];
  const Icon = meta.icon;
  return <Icon size={size} aria-hidden="true" style={{ color: meta.color, flexShrink: 0 }} />;
}

export default EntityIcon;
