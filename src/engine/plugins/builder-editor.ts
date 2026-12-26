import type { BuilderDraft } from '@/engine/plugins/builder';

export type BuilderEditorText = {
  input: string;
  settings: string;
  [key: string]: string;
};

/** Derives the raw JSON text shown in the builder's text fields from a draft. */
export function editorText(draft: BuilderDraft): BuilderEditorText {
  const text: BuilderEditorText = {
    input: JSON.stringify(draft.inputParameters ?? { type: 'object', properties: {} }, null, 2),
    settings: draft.settings.length > 0 ? JSON.stringify(draft.settings, null, 2) : '',
  };

  draft.actions.forEach((action, index) => {
    text[`${index}.inputSchema`] = JSON.stringify(action.inputSchema ?? {}, null, 2);
    text[`${index}.outputSchema`] = JSON.stringify(action.outputSchema ?? {}, null, 2);
  });

  return text;
}
