import { createLocalFile } from '@/platform/local-files/service';
import type { LocalFileReference, LocalOperationEvidence } from '@/platform/local-files/types';

export type LocalReportInput = {
  root?: string;
  path: string;
  title: string;
  body: string;
  /** Optional local source references; never Google Drive. */
  sources?: LocalFileReference[];
  generatedAt?: number;
};

/** Builds a Markdown report and stores it locally. No external service. */
export async function generateLocalReport(
  input: LocalReportInput
): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence; markdown: string }> {
  const generatedAt = input.generatedAt ?? Date.now();
  const lines: string[] = [
    `# ${input.title.trim()}`,
    '',
    `Generated: ${new Date(generatedAt).toISOString()}`,
    '',
    input.body.trim(),
  ];

  if (input.sources && input.sources.length > 0) {
    lines.push('', '## Local sources', '');

    for (const source of input.sources) {
      lines.push(`- \`${source.uri}\``);
    }
  }

  const markdown = `${lines.join('\n')}\n`;
  const created = await createLocalFile({
    root: input.root,
    path: input.path,
    content: markdown,
    overwrite: true,
  });

  return {
    ref: created.ref,
    evidence: { ...created.evidence, operation: 'report' },
    markdown,
  };
}
