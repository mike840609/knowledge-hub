import { orderSiblingsByPosition } from "@/modules/knowledge/domain/tree-rules";
import type { NodePlacement, TreeViewNode } from "@/modules/knowledge/ports/tree-repository";

/**
 * A Source's tree as the open transaction will leave it (list read batching design, "Folder sync").
 *
 * Read it after the Source row is locked. Every writer of a Source's tree takes that lock first, so
 * no row can change under the draft and a node needs no lock of its own. Nodes are placed here as
 * `placeNodeAtIndex` places them in the database, one after another; `changes()` is what is left to
 * write, so a node that moved several times is written once, and one that came back not at all.
 */
export class SourceTreeDraft {
  /** Every node by its id. */
  readonly nodes: ReadonlyMap<string, TreeViewNode>;
  private readonly byId = new Map<string, TreeViewNode>();
  private readonly byDocument = new Map<string, TreeViewNode>();
  /** Each parent's children, archived ones among them, in sibling order. */
  private readonly groups = new Map<string | null, TreeViewNode[]>();
  /** Where the database has each node. */
  private readonly stored = new Map<string, Omit<NodePlacement, "nodeId">>();

  constructor(rows: readonly TreeViewNode[]) {
    this.nodes = this.byId;
    for (const node of rows) {
      this.index(node);
      this.group(node.parentId).push(node);
    }
    for (const [parentId, group] of this.groups) this.groups.set(parentId, orderSiblingsByPosition(group));
    this.markStored(rows);
  }

  nodeOfDocument(documentId: string): TreeViewNode | undefined {
    return this.byDocument.get(documentId);
  }

  /** The nodes directly under a folder, or at the top, archived ones included, in sibling order. */
  children(parentId: string | null): readonly TreeViewNode[] {
    return this.group(parentId);
  }

  /** Whether a node is `ancestorId` or lies somewhere under it. */
  isWithin(nodeId: string, ancestorId: string): boolean {
    for (let id: string | null = nodeId; id !== null; id = this.byId.get(id)?.parentId ?? null) {
      if (id === ancestorId) return true;
    }
    return false;
  }

  /** Puts a new node under its parent, at `index` or at the end. */
  add(node: TreeViewNode, index = Number.MAX_SAFE_INTEGER): void {
    this.index(node);
    this.insert(this.group(node.parentId), node, index);
  }

  /** Takes a node from where it is and puts it at `index` under `parentId`. */
  place(node: TreeViewNode, parentId: string | null, index: number): void {
    const from = this.group(node.parentId);
    from.splice(from.indexOf(node), 1);
    number(from);
    node.parentId = parentId;
    this.insert(this.group(parentId), node, index);
  }

  /** Orders a group by the positions its nodes have now, then numbers it from 0 without gaps. */
  renumber(parentId: string | null): void {
    const group = orderSiblingsByPosition(this.group(parentId));
    this.groups.set(parentId, group);
    number(group);
  }

  /** Says that the database now has these nodes where they are here. */
  markStored(nodes: readonly TreeViewNode[]): void {
    for (const { id, parentId, position } of nodes) this.stored.set(id, { parentId, position });
  }

  /** The stored nodes that stand elsewhere now. */
  changes(): NodePlacement[] {
    return [...this.stored].flatMap(([nodeId, was]) => {
      const { parentId, position } = this.byId.get(nodeId)!;
      return parentId === was.parentId && position === was.position ? [] : [{ nodeId, parentId, position }];
    });
  }

  private group(parentId: string | null): TreeViewNode[] {
    let group = this.groups.get(parentId);
    if (!group) this.groups.set(parentId, (group = []));
    return group;
  }

  private index(node: TreeViewNode): void {
    this.byId.set(node.id, node);
    if (node.documentId !== null) this.byDocument.set(node.documentId, node);
  }

  private insert(group: TreeViewNode[], node: TreeViewNode, index: number): void {
    group.splice(Math.min(index, group.length), 0, node);
    number(group);
  }
}

function number(group: readonly TreeViewNode[]): void {
  group.forEach((node, position) => {
    node.position = position;
  });
}
