import type { Doc } from "../model/types";

/** Snapshot undo/redo. Documents are small, so whole-document JSON snapshots are simple and safe. */
export class History {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  constructor(private limit = 300) {}

  /** While a slider moves, all its changes are one undo step. */
  private held: "no" | "first" | "rest" = "no";
  hold(on: boolean): void {
    this.held = on ? "first" : "no";
  }

  push(doc: Doc): void {
    if (this.held === "rest") return;
    if (this.held === "first") this.held = "rest";
    this.undoStack.push(JSON.stringify(doc));
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }
  undo(current: Doc): Doc | null {
    const s = this.undoStack.pop();
    if (!s) return null;
    this.redoStack.push(JSON.stringify(current));
    return JSON.parse(s);
  }
  redo(current: Doc): Doc | null {
    const s = this.redoStack.pop();
    if (!s) return null;
    this.undoStack.push(JSON.stringify(current));
    return JSON.parse(s);
  }
  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }
  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
