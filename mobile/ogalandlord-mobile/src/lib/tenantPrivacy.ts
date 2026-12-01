/**
 * Repair costs are a landlord-only record. Tenant screens use these helpers as a second line of
 * defence (the API already redacts) so offline-cached or legacy payloads never reveal amounts spent.
 */
const COST_ADJUSTMENT = /^Adjusted total repair cost\b/i;
const INLINE_COST = /\s*\(Total repair cost:\s*₦?[\d,.]+\)/gi;
const NAIRA_AMOUNT = /₦\s?[\d,]+(\.\d+)?/g;

export function isRepairCostOnlyUpdate(note?: string | null): boolean {
  return !!note && COST_ADJUSTMENT.test(note.trim());
}

export function hideRepairCost(note?: string | null): string {
  if (!note) return '';
  if (isRepairCostOnlyUpdate(note)) return 'Repair record updated by your landlord.';
  return note.replace(INLINE_COST, '').replace(NAIRA_AMOUNT, '[amount hidden]').trim();
}
