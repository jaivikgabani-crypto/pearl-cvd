// Piece history event names, shown on the piece page and in Stock ("last: …").
export const EV: Record<string, string> = { purchased: 'Purchased', imported: 'From Kodllin', created: 'Created', grown: 'Grown (chocolate made)', loaded: 'Loaded into batch',
  grown_into_chocolate: 'Grown into chocolate', consumed: 'Consumed', completed: 'Completed', scrapped: 'Scrapped', unscrapped: 'Scrap undone',
  measured: 'Re-measured', status_changed: 'Status changed', issued: 'Issued', received: 'Received', faced: 'Faced', cut: 'Cut', seed_removed: 'Seed removed', polished: 'Polished', sent_to_polish: 'Sent to polish', polish_cancelled: 'Polish cancelled',
  separated: 'Separated at the laser', held: 'Put on hold', hold_handed: 'Handed to Deenanath', hold_verified: 'Held piece verified', hold_handover_cancelled: 'Handover taken back', hold_decided: 'Held piece: OK or REJECT', released: 'Back to stock from hold', unheld: 'Back into batch',
  final_details: 'Final details recorded', issued_to_owner: 'Issued to owner',
  cut_from_chocolate: 'Cut from chocolate', transferred: 'Transferred', kodllin_other: 'Kodllin record', laser_cancelled: 'Laser cancelled' };
export const evLabel = (t: string) => EV[t] ?? t.replace(/_/g, ' ');
