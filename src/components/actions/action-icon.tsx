import {
  Bot,
  Home,
  Archive,
  ArchiveRestore,
  CornerUpLeft,
  Database,
  ExternalLink,
  Maximize2,
  FilePlus,
  FolderInput,
  FolderPlus,
  Link2,
  Lock,
  LockOpen,
  PanelLeft,
  PanelRight,
  FileText,
  Network,
  Info,
  Pencil,
  Plus,
  CopyPlus,
  Search,
  Settings,
  Share2,
  Star,
  Upload,
  type LucideIcon,
} from "lucide-react";
import type { ActionIconName } from "./action-registry";

/**
 * The registry names its icons rather than importing them, so the rules stay
 * testable without pulling a component tree into a node test. This is the one
 * place those names become pictures.
 */
const icons: Record<ActionIconName, LucideIcon> = {
  "new-tab": ExternalLink,
  "side-peek": PanelRight,
  expand: Maximize2,
  home: Home,
  agent: Bot,
  "copy-link": Link2,
  duplicate: CopyPlus,
  sidebar: PanelLeft,
  knowledge: FileText,
  search: Search,
  graph: Network,
  sources: Database,
  settings: Settings,
  create: Plus,
  import: Upload,
  open: FileText,
  edit: Pencil,
  // Not a chain: Copy link already is one, and the two sit side by side in
  // the row menu while doing very different things.
  share: Share2,
  favorite: Star,
  details: Info,
  backlinks: CornerUpLeft,
  "new-document": FilePlus,
  "new-folder": FolderPlus,
  rename: Pencil,
  move: FolderInput,
  archive: Archive,
  restore: ArchiveRestore,
  lock: Lock,
  unlock: LockOpen,
};

export function ActionIcon({ name, className = "h-4 w-4 shrink-0 text-kh-text-muted" }: { name: ActionIconName; className?: string }) {
  const Icon = icons[name];
  return <Icon className={className} aria-hidden="true" />;
}
