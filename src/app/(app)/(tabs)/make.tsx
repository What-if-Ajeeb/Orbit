import { ArtifactsBrowser } from '@/components/artifacts/ArtifactsBrowser';
import { MakeStarters } from '@/components/make/MakeStarters';

/**
 * Make keeps editable deliverables in front: templates create normal versioned
 * artifacts, and repeatable workflows stay one tap away without owning the tab.
 */
export default function MakeScreen() {
  return (
    <ArtifactsBrowser
      title="Make"
      subtitle="Editable decks, models, briefs, boards, dashboards, and everyday lists."
      headerExtra={<MakeStarters />}
      emptyTitle="Make your first deliverable"
      emptyMessage="Start from a template above, or ask Orbit to make a deck, model, brief, board, or dashboard."
    />
  );
}
