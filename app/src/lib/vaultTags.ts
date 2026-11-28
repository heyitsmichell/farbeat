// Date Vault card tags: raw date_cards values -> readable chips (QA-E05).
export function vaultTags(card: { mode: string; budget: number; energy: string }): string[] {
  const mode = card.mode === 'apart' ? 'Apart · at home' : card.mode === 'together' ? 'Together · out' : card.mode;
  const budget = ['Free', 'Under $30', 'Treat', 'Treat'][card.budget] ?? 'Treat';
  const effort = ({ low: 'Easy', med: 'About 2 hours', high: 'A full day' } as Record<string, string>)[card.energy] ?? card.energy;
  return [mode, budget, effort];
}
