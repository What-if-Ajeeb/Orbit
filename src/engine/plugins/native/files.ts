import {
  ARTIFACT_CONTENT_MAX,
  ARTIFACT_TITLE_MAX,
  ArtifactStore,
  isArtifactType,
} from '@/engine/artifacts/index';
import { SafetyTrash } from '@/engine/safety/trash';

import { seedPluginManifest } from '@/engine/plugins/manifest-seed';
import type {
  PluginImplementation,
  PluginManifest,
} from '@/engine/plugins/types';
import {
  nativeOutputSchema,
  nativeTool,
  objectSchema,
  readNumber,
  readString,
  registerPluginTools,
} from '@/engine/plugins/native/helpers';

export const FILES_PLUGIN_ID = 'orbit.builtin.files';

const READ_CONTENT_MAX = 20_000;

export const filesManifest: PluginManifest = seedPluginManifest({
  pluginId: FILES_PLUGIN_ID,
  name: 'ORBIT Files',
  version: '1.0.0',
  description:
    'User-scoped access to ORBIT artifacts and the local safety trash. It reuses ArtifactStore and SafetyTrash; it does not expose a raw filesystem API.',
  category: 'storage',
  icon: 'folder-outline',
  minimumOrbitVersion: '1.0.0',
  platformSupport: ['android', 'ios', 'web'],
  entryPoint: { kind: 'builtin', moduleId: 'orbit-native-files' },
  permissions: ['ai.invoke', 'files.read', 'files.write'],
  capabilities: ['storage.namespaced', 'tools.ai'],
  dependencies: [{ pluginId: 'orbit.core.tools', version: '^1.0.0' }],
  lifecycleHooks: ['onStart', 'onStop', 'onError'],
  dataSchemaVersion: 1,
});

const LIST_OUTPUT_SCHEMA = nativeOutputSchema({
  total: { type: 'integer' },
  files: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        type: { type: 'string' },
        version: { type: 'integer' },
        updatedAt: { type: 'integer' },
      },
      required: ['id', 'title', 'type', 'version', 'updatedAt'],
      additionalProperties: false,
    },
  },
});

const CONTENT_OUTPUT_SCHEMA = nativeOutputSchema({
  id: { type: 'string' },
  title: { type: 'string' },
  type: { type: 'string' },
  version: { type: 'integer' },
  content: { type: 'string' },
  truncated: { type: 'boolean' },
});

const MUTATION_OUTPUT_SCHEMA = nativeOutputSchema({
  id: { type: 'string' },
  version: { type: 'integer' },
  updatedAt: { type: 'integer' },
});

const TRASH_OUTPUT_SCHEMA = nativeOutputSchema({
  total: { type: 'integer' },
  items: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        kind: { type: 'string' },
        mimeType: { type: 'string' },
        size: { type: 'integer' },
        status: { type: 'string' },
        deletedAt: { type: 'integer' },
        expiresAt: { type: 'integer' },
      },
      required: [
        'id',
        'name',
        'kind',
        'mimeType',
        'size',
        'status',
        'deletedAt',
        'expiresAt',
      ],
      additionalProperties: false,
    },
  },
});

function requireArtifactType(value: string): 'markdown' | 'html' | 'svg' | 'code' {
  if (!isArtifactType(value)) {
    throw new Error('type must be markdown, html, svg or code.');
  }
  return value;
}

const listFilesTool = nativeTool('files_list', {
  name: 'files_list',
  description: 'List the current user’s ORBIT artifacts without loading their content.',
  parameters: objectSchema(
    { limit: { type: 'integer', minimum: 1, maximum: 100 } },
    []
  ),
  outputSchema: LIST_OUTPUT_SCHEMA,
  permissions: ['files.read'],
  async execute(args, context) {
    const limit = readNumber(args, 'limit', { min: 1, max: 100 }) ?? 50;
    const files = await new ArtifactStore(context.db).list(context.userId, limit);

    return {
      total: files.length,
      files: files.map((file) => ({
        id: file.id,
        title: file.title,
        type: file.type,
        version: file.currentVersion,
        updatedAt: file.updatedAt,
      })),
    };
  },
});

const readFileTool = nativeTool('files_read', {
  name: 'files_read',
  description:
    'Read one artifact, or a specific retained version, for the current user. Content is capped to keep tool output bounded.',
  parameters: objectSchema(
    {
      id: { type: 'string', minLength: 1, maxLength: 80 },
      version: { type: 'integer', minimum: 1, maximum: 30 },
    },
    ['id']
  ),
  outputSchema: CONTENT_OUTPUT_SCHEMA,
  permissions: ['files.read'],
  async execute(args, context) {
    const id = readString(args, 'id', { required: true, maxLength: 80 })!;
    const version = readNumber(args, 'version', { min: 1, max: 30 });
    const store = new ArtifactStore(context.db);
    const detail = await store.get(context.userId, id);

    if (!detail) {
      throw new Error('Artifact not found for this user.');
    }

    let content = detail.content;
    let selectedVersion = detail.currentVersion;

    if (version !== undefined) {
      const selected = await store.getVersion(context.userId, id, version);

      if (!selected) {
        throw new Error('Artifact version not found for this user.');
      }

      content = selected.content;
      selectedVersion = selected.version;
    }

    const truncated = content.length > READ_CONTENT_MAX;

    return {
      id: detail.id,
      title: detail.title,
      type: detail.type,
      version: selectedVersion,
      content: truncated ? content.slice(0, READ_CONTENT_MAX) : content,
      truncated,
    };
  },
});

const createFileTool = nativeTool('files_create', {
  name: 'files_create',
  description:
    'Create a new ORBIT artifact for the current conversation. Requires explicit approval.',
  parameters: objectSchema(
    {
      title: { type: 'string', minLength: 1, maxLength: ARTIFACT_TITLE_MAX },
      type: { type: 'string', enum: ['markdown', 'html', 'svg', 'code'] },
      language: { type: 'string', maxLength: 40 },
      content: { type: 'string', maxLength: ARTIFACT_CONTENT_MAX },
    },
    ['title', 'type', 'content']
  ),
  outputSchema: MUTATION_OUTPUT_SCHEMA,
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args, context) {
    const title = readString(args, 'title', {
      required: true,
      maxLength: ARTIFACT_TITLE_MAX,
    })!;
    const type = requireArtifactType(readString(args, 'type', { required: true })!);
    const content = readString(args, 'content', {
      required: true,
      maxLength: ARTIFACT_CONTENT_MAX,
      trim: false,
      allowEmpty: true,
    })!;
    const language = readString(args, 'language', { maxLength: 40 });
    const artifact = await new ArtifactStore(context.db).create(context.userId, {
      title,
      type,
      language,
      content,
      conversationId: context.conversationId,
    });

    return {
      id: artifact.id,
      version: artifact.currentVersion,
      updatedAt: artifact.updatedAt,
    };
  },
});

const writeFileTool = nativeTool('files_write', {
  name: 'files_write',
  description:
    'Add a new version to an existing artifact. Requires explicit approval.',
  parameters: objectSchema(
    {
      id: { type: 'string', minLength: 1, maxLength: 80 },
      content: { type: 'string', maxLength: ARTIFACT_CONTENT_MAX },
      summary: { type: 'string', maxLength: 240 },
    },
    ['id', 'content']
  ),
  outputSchema: MUTATION_OUTPUT_SCHEMA,
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args, context) {
    const id = readString(args, 'id', { required: true, maxLength: 80 })!;
    const content = readString(args, 'content', {
      required: true,
      maxLength: ARTIFACT_CONTENT_MAX,
      trim: false,
      allowEmpty: true,
    })!;
    const summary = readString(args, 'summary', { maxLength: 240 });
    const artifact = await new ArtifactStore(context.db).addVersion(
      context.userId,
      id,
      content,
      summary
    );

    return {
      id: artifact.id,
      version: artifact.currentVersion,
      updatedAt: artifact.updatedAt,
    };
  },
});

const restoreFileTool = nativeTool('files_restore_version', {
  name: 'files_restore_version',
  description:
    'Restore a retained artifact version as the current version. Requires explicit approval.',
  parameters: objectSchema(
    {
      id: { type: 'string', minLength: 1, maxLength: 80 },
      version: { type: 'integer', minimum: 1, maximum: 30 },
    },
    ['id', 'version']
  ),
  outputSchema: MUTATION_OUTPUT_SCHEMA,
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args, context) {
    const id = readString(args, 'id', { required: true, maxLength: 80 })!;
    const version = readNumber(args, 'version', {
      required: true,
      min: 1,
      max: 30,
    })!;
    const artifact = await new ArtifactStore(context.db).restoreVersion(
      context.userId,
      id,
      version
    );

    return {
      id: artifact.id,
      version: artifact.currentVersion,
      updatedAt: artifact.updatedAt,
    };
  },
});

const removeFileTool = nativeTool('files_remove', {
  name: 'files_remove',
  description: 'Remove one of the current user’s artifacts. Requires explicit approval.',
  parameters: objectSchema(
    { id: { type: 'string', minLength: 1, maxLength: 80 } },
    ['id']
  ),
  outputSchema: nativeOutputSchema({ removed: { type: 'boolean' } }),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args, context) {
    const id = readString(args, 'id', { required: true, maxLength: 80 })!;
    const store = new ArtifactStore(context.db);

    if (!(await store.exists(context.userId, id))) {
      throw new Error('Artifact not found for this user.');
    }

    await store.remove(context.userId, id);
    return { removed: true };
  },
});

const listTrashTool = nativeTool('files_trash_list', {
  name: 'files_trash_list',
  description:
    'List local safety-trash items for the current user. Returns metadata only, never stored paths or bytes.',
  parameters: objectSchema({}, []),
  outputSchema: TRASH_OUTPUT_SCHEMA,
  permissions: ['files.read'],
  execute(_args, context) {
    return new SafetyTrash(context.db).list(context.userId).then((items) => ({
      total: items.length,
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        kind: item.kind,
        mimeType: item.mimeType,
        size: item.size,
        status: item.status,
        deletedAt: item.deletedAt,
        expiresAt: item.expiresAt,
      })),
    }));
  },
});



// ---------- Local Drive / Local File System (separate from Google Drive) ----------
// No silent fallback. Approved local roots only. Sandbox + approvals preserved.

const localSearchTool = nativeTool('local_files_search', {
  name: 'local_files_search',
  description:
    'Search local files under an approved local root. Not Google Drive. Honest not_found/permission/io.',
  parameters: objectSchema(
    {
      root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 },
      query: { type: 'string', maxLength: 200 },
      limit: { type: 'integer', minimum: 1, maximum: 200 },
      recursive: { type: 'boolean' },
    },
    []
  ),
  permissions: ['files.read'],
  async execute(args, context) {
    void context;
    return (await import('@/platform/local-files/service')).searchLocalFiles({
      root: typeof args.root === 'string' ? args.root : undefined,
      query: typeof args.query === 'string' ? args.query : undefined,
      limit: typeof args.limit === 'number' ? args.limit : undefined,
      recursive: typeof args.recursive === 'boolean' ? args.recursive : undefined,
    });
  },
});

const localReadTool = nativeTool('local_files_read', {
  name: 'local_files_read',
  description: 'Read a local file under an approved root. Not Google Drive.',
  parameters: objectSchema(
    { uri: { type: 'string', minLength: 1, maxLength: 2048 }, root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 } },
    ['uri']
  ),
  permissions: ['files.read'],
  async execute(args) {
    return (await import('@/platform/local-files/service')).readLocalFile(
      readString(args, 'uri', { required: true, maxLength: 2048 })!,
      typeof args.root === 'string' ? args.root : undefined
    );
  },
});

const localCreateFileTool = nativeTool('local_files_create', {
  name: 'local_files_create',
  description: 'Create a local file under an approved root. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    {
      path: { type: 'string', minLength: 1, maxLength: 2048 },
      content: { type: 'string' },
      overwrite: { type: 'boolean' },
      root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 },
    },
    ['path', 'content']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args) {
    return (await import('@/platform/local-files/service')).createLocalFile({
      root: typeof args.root === 'string' ? args.root : undefined,
      path: readString(args, 'path', { required: true, maxLength: 2048 })!,
      content: readString(args, 'content', {
        required: true,
        trim: false,
        allowEmpty: true,
      }) ?? '',
      overwrite: args.overwrite === true,
    });
  },
});

const localCreateFolderTool = nativeTool('local_folders_create', {
  name: 'local_folders_create',
  description: 'Create a local folder under an approved root. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    { path: { type: 'string', minLength: 1, maxLength: 2048 }, root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 } },
    ['path']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args) {
    return (await import('@/platform/local-files/service')).createLocalFolder({
      root: typeof args.root === 'string' ? args.root : undefined,
      path: readString(args, 'path', { required: true, maxLength: 2048 })!,
    });
  },
});

const localEditTool = nativeTool('local_files_edit', {
  name: 'local_files_edit',
  description: 'Edit a local file under an approved root. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    {
      uri: { type: 'string', minLength: 1, maxLength: 2048 },
      old: { type: 'string' },
      new: { type: 'string' },
      replaceAll: { type: 'boolean' },
      root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 },
    },
    ['uri', 'old', 'new']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args) {
    return (await import('@/platform/local-files/service')).editLocalFile({
      uri: readString(args, 'uri', { required: true, maxLength: 2048 })!,
      old: readString(args, 'old', { required: true, trim: false }) ?? '',
      new: readString(args, 'new', {
        required: true,
        trim: false,
        allowEmpty: true,
      }) ?? '',
      replaceAll: args.replaceAll === true,
      root: typeof args.root === 'string' ? args.root : undefined,
    });
  },
});

const localSaveTool = nativeTool('local_files_save', {
  name: 'local_files_save',
  description: 'Save a local file atomically under an approved root. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    {
      uri: { type: 'string', minLength: 1, maxLength: 2048 },
      content: { type: 'string' },
      root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 },
    },
    ['uri', 'content']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args) {
    return (await import('@/platform/local-files/service')).saveLocalFile({
      uri: readString(args, 'uri', { required: true, maxLength: 2048 })!,
      content: readString(args, 'content', {
        required: true,
        trim: false,
        allowEmpty: true,
      }) ?? '',
      root: typeof args.root === 'string' ? args.root : undefined,
    });
  },
});

const localRenameTool = nativeTool('local_files_rename', {
  name: 'local_files_rename',
  description: 'Rename a local file/folder under an approved root. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    { uri: { type: 'string', minLength: 1, maxLength: 2048 }, newName: { type: 'string', minLength: 1, maxLength: 255 }, root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 } },
    ['uri', 'newName']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args) {
    return (await import('@/platform/local-files/service')).renameLocal({
      uri: readString(args, 'uri', { required: true, maxLength: 2048 })!,
      newName: readString(args, 'newName', { required: true, maxLength: 255 })!,
      root: typeof args.root === 'string' ? args.root : undefined,
    });
  },
});

const localMoveTool = nativeTool('local_files_move', {
  name: 'local_files_move',
  description: 'Move a local file/folder under an approved root. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    { uri: { type: 'string', minLength: 1, maxLength: 2048 }, destination: { type: 'string', minLength: 1, maxLength: 2048 }, root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 } },
    ['uri', 'destination']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args) {
    return (await import('@/platform/local-files/service')).moveLocal({
      uri: readString(args, 'uri', { required: true, maxLength: 2048 })!,
      destination: readString(args, 'destination', { required: true, maxLength: 2048 })!,
      root: typeof args.root === 'string' ? args.root : undefined,
    });
  },
});

const localSafPickTool = nativeTool('local_saf_pick_folder', {
  name: 'local_saf_pick_folder',
  description:
    'Android SAF: user picks a folder; persisted content:// tree. Requires approval. Not Google Drive.',
  parameters: objectSchema({ initialUri: { type: 'string', maxLength: 2048 } }, []),
  permissions: ['files.read', 'files.write'],
  requiresApproval: true,
  async execute(args, context) {
    const grant = await (await import('@/platform/local-files/saf')).pickAuthorizedAndroidFolder(
      context.userId,
      typeof args.initialUri === 'string' ? args.initialUri : undefined
    );
    await (await import('@/platform/local-files/saf')).saveSafGrant(context.db, grant);
    return grant;
  },
});

const localSafListTool = nativeTool('local_saf_list', {
  name: 'local_saf_list',
  description: 'List persisted Android SAF grants. Not Google Drive.',
  parameters: objectSchema({}, []),
  permissions: ['files.read'],
  async execute(_args, context) {
    return {
      grants: await (await import('@/platform/local-files/saf')).listSafGrants(
        context.db,
        context.userId
      ),
    };
  },
});

const localSafRevokeTool = nativeTool('local_saf_revoke', {
  name: 'local_saf_revoke',
  description: 'Revoke a persisted Android SAF grant. Requires approval. Not Google Drive.',
  parameters: objectSchema({ id: { type: 'string', minLength: 1, maxLength: 80 } }, ['id']),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args, context) {
    await (await import('@/platform/local-files/saf')).revokeSafGrant(
      context.db,
      readString(args, 'id', { required: true, maxLength: 80 })!,
      context.userId
    );
    return { revoked: true };
  },
});



const localSafListDirectoryTool = nativeTool('local_saf_list_directory', {
  name: 'local_saf_list_directory',
  description: 'List a folder inside a persisted Android SAF grant. Not Google Drive.',
  parameters: objectSchema(
    {
      grantId: { type: 'string', minLength: 1, maxLength: 120 },
      relative: { type: 'string', maxLength: 2048 },
    },
    ['grantId']
  ),
  permissions: ['files.read'],
  async execute(args, context) {
    return (await import('@/platform/local-files/saf')).listSafDirectory(context.db, {
      userId: context.userId,
      grantId: readString(args, 'grantId', { required: true, maxLength: 120 })!,
      relative: readString(args, 'relative', { maxLength: 2048 }) ?? undefined,
    });
  },
});

const localSafReadTool = nativeTool('local_saf_read', {
  name: 'local_saf_read',
  description: 'Read a file inside a persisted Android SAF grant. Not Google Drive.',
  parameters: objectSchema(
    {
      grantId: { type: 'string', minLength: 1, maxLength: 120 },
      relative: { type: 'string', minLength: 1, maxLength: 2048 },
    },
    ['grantId', 'relative']
  ),
  permissions: ['files.read'],
  async execute(args, context) {
    return (await import('@/platform/local-files/saf')).readSafFile(context.db, {
      userId: context.userId,
      grantId: readString(args, 'grantId', { required: true, maxLength: 120 })!,
      relative: readString(args, 'relative', { required: true, maxLength: 2048 })!,
    });
  },
});

const localSafWriteTool = nativeTool('local_saf_write', {
  name: 'local_saf_write',
  description:
    'Write a file inside a persisted Android SAF grant. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    {
      grantId: { type: 'string', minLength: 1, maxLength: 120 },
      relative: { type: 'string', minLength: 1, maxLength: 2048 },
      content: { type: 'string' },
      overwrite: { type: 'boolean' },
    },
    ['grantId', 'relative', 'content']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args, context) {
    return (await import('@/platform/local-files/saf')).writeSafFile(context.db, {
      userId: context.userId,
      grantId: readString(args, 'grantId', { required: true, maxLength: 120 })!,
      relative: readString(args, 'relative', { required: true, maxLength: 2048 })!,
      content: readString(args, 'content', {
        required: true,
        trim: false,
        allowEmpty: true,
      }) ?? '',
      overwrite: args.overwrite === true,
    });
  },
});

const localSafCreateFolderTool = nativeTool('local_saf_create_folder', {
  name: 'local_saf_create_folder',
  description:
    'Create a folder inside a persisted Android SAF grant. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    {
      grantId: { type: 'string', minLength: 1, maxLength: 120 },
      relative: { type: 'string', minLength: 1, maxLength: 2048 },
    },
    ['grantId', 'relative']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args, context) {
    return (await import('@/platform/local-files/saf')).createSafFolder(context.db, {
      userId: context.userId,
      grantId: readString(args, 'grantId', { required: true, maxLength: 120 })!,
      relative: readString(args, 'relative', { required: true, maxLength: 2048 })!,
    });
  },
});

const localReportCreateTool = nativeTool('local_report_create', {
  name: 'local_report_create',
  description:
    'Generate a local Markdown report and store it under an approved local root. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    {
      path: { type: 'string', minLength: 1, maxLength: 2048 },
      title: { type: 'string', minLength: 1, maxLength: 240 },
      body: { type: 'string' },
      root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 },
    },
    ['path', 'title', 'body']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args) {
    const { generateLocalReport } = await import('@/platform/local-files/reports');
    return generateLocalReport({
      root: typeof args.root === 'string' ? args.root : undefined,
      path: readString(args, 'path', { required: true, maxLength: 2048 })!,
      title: readString(args, 'title', { required: true, maxLength: 240 })!,
      body: readString(args, 'body', {
        required: true,
        trim: false,
        allowEmpty: true,
      }) ?? '',
    });
  },
});



const localOrganizeTool = nativeTool('local_files_organize', {
  name: 'local_files_organize',
  description: 'Organize a local file into a local folder under an approved root. Requires approval. Not Google Drive.',
  parameters: objectSchema(
    { uri: { type: 'string', minLength: 1, maxLength: 2048 }, destinationFolder: { type: 'string', minLength: 1, maxLength: 2048 }, root: { type: 'string', enum: ['orbit_document', 'orbit_safety', 'orbit_cache'], maxLength: 2048 } },
    ['uri', 'destinationFolder']
  ),
  permissions: ['files.write'],
  requiresApproval: true,
  async execute(args) {
    const { organizeLocal } = await import('@/platform/local-files/service');
    return organizeLocal({
      uri: readString(args, 'uri', { required: true, maxLength: 2048 })!,
      destinationFolder: readString(args, 'destinationFolder', { required: true, maxLength: 2048 })!,
      root: typeof args.root === 'string' ? args.root : undefined,
    });
  },
});

const FILES_TOOLS = [
  // Local Drive / Local FS tools are added below; existing artifact tools unchanged.
  listFilesTool,
  readFileTool,
  createFileTool,
  writeFileTool,
  restoreFileTool,
  removeFileTool,
  listTrashTool,
  localSearchTool,
  localReadTool,
  localCreateFileTool,
  localCreateFolderTool,
  localEditTool,
  localSaveTool,
  localRenameTool,
  localMoveTool,
  localOrganizeTool,
  localSafPickTool,
  localSafListTool,
  localSafRevokeTool,
  localSafListDirectoryTool,
  localSafReadTool,
  localSafWriteTool,
  localSafCreateFolderTool,
  localReportCreateTool,
];

export const filesImplementation: PluginImplementation = {
  hooks: {
    onStart() {
      console.log('[plugin:orbit.builtin.files] files plugin started');
    },
    onStop() {
      console.log('[plugin:orbit.builtin.files] files plugin stopped');
    },
    onError() {
      console.warn('[plugin:orbit.builtin.files] files plugin reported an error');
    },
  },
  async activate(sdk) {
    await registerPluginTools(sdk, FILES_TOOLS);
  },
};
