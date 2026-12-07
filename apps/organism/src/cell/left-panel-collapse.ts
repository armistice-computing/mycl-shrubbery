/**
 * Which right panel shows when the expanded left panel closes.
 *
 * Opening the Graph in the left panel widens it ("rolls it out") and records
 * the right panel exactly as it was, `none` included. A plain widening keeps
 * the same state in `preExpandRightPanel`; closing either kind of expansion
 * restores that state rather than opening a panel the person had closed.
 * Closing a rolled out Graph uses the roll-out record because it is the
 * authoritative snapshot of that entry into Graph.
 */
import type { RightPanelMode } from '@shrubbery/nucleus'

export interface GraphRolloutRecord {
  readonly rightPanel: RightPanelMode
}

export function rightPanelAfterLeftCollapse(
  rollout: GraphRolloutRecord | null,
  preExpandRightPanel: RightPanelMode,
): RightPanelMode {
  return rollout ? rollout.rightPanel : preExpandRightPanel
}
