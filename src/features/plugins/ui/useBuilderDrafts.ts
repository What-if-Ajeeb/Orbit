import { useCallback, useEffect, useRef, useState } from 'react';

import {
  PLUGIN_PLATFORM_LOADING_MESSAGE,
  usePluginPlatform,
} from '@/features/plugins/state/context';
import {
  deleteBuilderDraft,
  duplicateBuilderDraft,
  getBuilderDraft,
  loadBuilderDrafts,
  saveBuilderDraft,
} from '@/engine/plugins/builder-store';
import type { BuilderDraft } from '@/engine/plugins/builder';

export type BuilderDraftsState = {
  drafts: BuilderDraft[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  save: (draft: BuilderDraft) => Promise<BuilderDraft>;
  remove: (pluginId: string) => Promise<void>;
  duplicate: (
    pluginId: string,
    newPluginId: string,
    newName: string
  ) => Promise<BuilderDraft>;
  find: (pluginId: string) => Promise<BuilderDraft | null>;
};

function draftErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Loads and mutates builder drafts through the canonical persistence seam. */
export function useBuilderDrafts(): BuilderDraftsState {
  const platform = usePluginPlatform();
  const persistence = platform?.persistence ?? null;
  const [drafts, setDrafts] = useState<BuilderDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const persistenceRef = useRef(persistence);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    persistenceRef.current = persistence;
  }, [persistence]);

  // Serializes persistence operations so a focus reload started before a save
  // or delete cannot overwrite the newer in-memory list with stale data.
  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const result = queueRef.current.then(task, task);
    queueRef.current = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }, []);

  const reload = useCallback(async () => {
    const target = persistence;

    if (!target) {
      return;
    }

    return enqueue(async () => {
      try {
        const next = await loadBuilderDrafts(target);

        if (mounted.current && persistenceRef.current === target) {
          setDrafts(next);
          setError(null);
        }
      } catch (loadError) {
        if (mounted.current && persistenceRef.current === target) {
          setError(
            draftErrorMessage(loadError, 'Could not load builder drafts.')
          );
        }
      } finally {
        if (mounted.current && persistenceRef.current === target) {
          setLoading(false);
        }
      }
    });
  }, [enqueue, persistence]);

  useEffect(() => {
    if (!persistence) {
      return;
    }

    void reload();
  }, [persistence, reload]);

  const save = useCallback(
    async (draft: BuilderDraft) => {
      const target = persistence;

      if (!target) {
        throw new Error(PLUGIN_PLATFORM_LOADING_MESSAGE);
      }

      try {
        return await enqueue(async () => {
          const next = await saveBuilderDraft(target, draft);

          if (mounted.current && persistenceRef.current === target) {
            setDrafts((current) => [
              next,
              ...current.filter((entry) => entry.pluginId !== next.pluginId),
            ]);
            setError(null);
          }

          return next;
        });
      } catch (saveError) {
        if (mounted.current && persistenceRef.current === target) {
          setError(
            draftErrorMessage(saveError, 'Could not save the draft.')
          );
        }
        throw saveError;
      }
    },
    [enqueue, persistence]
  );

  const remove = useCallback(
    async (pluginId: string) => {
      const target = persistence;

      if (!target) {
        throw new Error(PLUGIN_PLATFORM_LOADING_MESSAGE);
      }

      try {
        await enqueue(async () => {
          await deleteBuilderDraft(target, pluginId);

          if (mounted.current && persistenceRef.current === target) {
            setDrafts((current) =>
              current.filter((entry) => entry.pluginId !== pluginId)
            );
            setError(null);
          }
        });
      } catch (removeError) {
        if (mounted.current && persistenceRef.current === target) {
          setError(
            draftErrorMessage(removeError, 'Could not delete the draft.')
          );
        }
        throw removeError;
      }
    },
    [enqueue, persistence]
  );

  const duplicate = useCallback(
    async (pluginId: string, newPluginId: string, newName: string) => {
      const target = persistence;

      if (!target) {
        throw new Error(PLUGIN_PLATFORM_LOADING_MESSAGE);
      }

      try {
        return await enqueue(async () => {
          const next = await duplicateBuilderDraft(
            target,
            pluginId,
            newPluginId,
            newName
          );

          if (mounted.current && persistenceRef.current === target) {
            setDrafts((current) => [
              next,
              ...current.filter((entry) => entry.pluginId !== next.pluginId),
            ]);
            setError(null);
          }

          return next;
        });
      } catch (duplicateError) {
        if (mounted.current && persistenceRef.current === target) {
          setError(
            draftErrorMessage(duplicateError, 'Could not duplicate the draft.')
          );
        }
        throw duplicateError;
      }
    },
    [enqueue, persistence]
  );

  const find = useCallback(
    async (pluginId: string) =>
      persistence ? getBuilderDraft(persistence, pluginId) : null,
    [persistence]
  );

  return { drafts, loading, error, reload, save, remove, duplicate, find };
}
