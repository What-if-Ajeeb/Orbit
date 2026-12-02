import { ArtifactsBrowser } from '@/components/artifacts/ArtifactsBrowser';

/** Library of artifacts the agent has created for this user. */
export default function ArtifactsScreen() {
  return (
    <ArtifactsBrowser
      title="Artifacts"
      subtitle="Documents, pages, graphics, and code created with Orbit."
      emptyTitle="No artifacts yet"
      emptyMessage="Ask Orbit to make a document, page, graphic, or code file and it will appear here."
    />
  );
}
