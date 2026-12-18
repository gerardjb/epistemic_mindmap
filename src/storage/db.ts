import Dexie, { type EntityTable, type Table } from 'dexie';
import {
  GraphSchema,
  NodePrimerSchema,
  ProfileMetadataSchema,
  SessionRecordSchema,
  SpaceLinkSchema,
  type KnowledgeGraph,
  type NodePrimer,
  type ProfileMetadata,
  type SessionRecord,
  type SpaceLink,
} from '../schema';

export type StoredGraphRecord = {
  profileId: string;
  id: string;
  graph: KnowledgeGraph;
  updatedAt: string;
};

export type StoredPrimerRecord = {
  profileId: string;
  graphId: string;
  nodeId: string;
  primer: NodePrimer;
  updatedAt: string;
};

export const DEFAULT_DATABASE_NAME = 'epistemic-atlas-db';

export function resolveConfiguredDatabaseName(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_DB_NAME as string | undefined)?.trim()
      : undefined;
  return configured && configured.length > 0 ? configured : DEFAULT_DATABASE_NAME;
}

export function resolveDefaultCartridgeId(): string | undefined {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_DEFAULT_CARTRIDGE_ID as string | undefined)?.trim()
      : undefined;
  return configured && configured.length > 0 ? configured : undefined;
}

export class EpistemicAtlasDB extends Dexie {
  profiles!: EntityTable<ProfileMetadata, 'profileId'>;
  graphs!: Table<StoredGraphRecord, [string, string]>;
  sessions!: EntityTable<SessionRecord, 'id'>;
  primers!: Table<StoredPrimerRecord, [string, string, string]>;
  spaceLinks!: EntityTable<SpaceLink, 'id'>;

  constructor(databaseName = resolveConfiguredDatabaseName()) {
    super(databaseName);
    this.version(1).stores({
      profiles: 'profileId, name, updatedAt',
      graphs: '[profileId+id], profileId, updatedAt',
      sessions: 'id, profileId, [profileId+graphId], targetNodeId, completedAt',
    });
    this.version(2).stores({
      profiles: 'profileId, name, createdAt, updatedAt',
      graphs: '[profileId+id], profileId, updatedAt',
      sessions: 'id, profileId, [profileId+graphId], targetNodeId, completedAt',
    });
    this.version(3).stores({
      profiles: 'profileId, name, createdAt, updatedAt',
      graphs: '[profileId+id], profileId, updatedAt',
      sessions: 'id, profileId, [profileId+graphId], targetNodeId, completedAt',
      primers: '[profileId+graphId+nodeId], profileId, [profileId+graphId], updatedAt',
    });
    this.version(4).stores({
      profiles: 'profileId, name, createdAt, updatedAt',
      graphs: '[profileId+id], profileId, updatedAt',
      sessions: 'id, profileId, [profileId+graphId], targetNodeId, completedAt',
      primers: '[profileId+graphId+nodeId], profileId, [profileId+graphId], updatedAt',
      spaceLinks: 'id, profileId, sourceGraphId, targetGraphId, createdAt',
    });
  }
}

export type AtlasPersistenceStore = {
  readonly backend: 'indexeddb' | 'memory';
  listProfiles(): Promise<ProfileMetadata[]>;
  getProfile(profileId: string): Promise<ProfileMetadata | undefined>;
  saveProfile(profile: ProfileMetadata): Promise<ProfileMetadata>;
  deleteProfile(profileId: string): Promise<void>;
  listGraphsForProfile(profileId: string): Promise<KnowledgeGraph[]>;
  getGraphForProfile(profileId: string, graphId: string): Promise<KnowledgeGraph | undefined>;
  saveGraphForProfile(profileId: string, graph: KnowledgeGraph): Promise<KnowledgeGraph>;
  deleteGraphForProfile(profileId: string, graphId: string): Promise<void>;
  saveSessionRecord(record: SessionRecord): Promise<SessionRecord>;
  listSessionsForNode(
    profileId: string,
    graphId: string,
    targetNodeId: string,
  ): Promise<SessionRecord[]>;
  listSessionsForProfile(profileId: string): Promise<SessionRecord[]>;
  getPrimerForNode(
    profileId: string,
    graphId: string,
    nodeId: string,
  ): Promise<NodePrimer | undefined>;
  listPrimersForProfile(profileId: string): Promise<Array<{ graphId: string; primer: NodePrimer }>>;
  savePrimerForNode(profileId: string, graphId: string, primer: NodePrimer): Promise<NodePrimer>;
  deletePrimerForNode(profileId: string, graphId: string, nodeId: string): Promise<void>;
  listSpaceLinksForProfile(profileId: string): Promise<SpaceLink[]>;
  saveSpaceLink(link: SpaceLink): Promise<SpaceLink>;
  deleteSpaceLink(linkId: string): Promise<void>;
  deleteNodeArtifacts(profileId: string, graphId: string, nodeId: string): Promise<void>;
  deleteGraphArtifacts(profileId: string, graphId: string): Promise<void>;
  ensureSeededProfiles(
    starterCartridges: readonly KnowledgeGraph[],
    options?: { defaultCartridgeId?: string },
  ): Promise<{
    profiles: ProfileMetadata[];
    activeProfile: ProfileMetadata;
    graphs: KnowledgeGraph[];
  }>;
  clearAll(): Promise<void>;
};

const ACTIVE_PROFILE_STORAGE_KEY_PREFIX = 'epistemic-atlas:active-profile:v1';

export function getActiveProfileStorageKey(
  databaseName: string = resolveConfiguredDatabaseName(),
): string {
  if (!databaseName || databaseName === DEFAULT_DATABASE_NAME) {
    return ACTIVE_PROFILE_STORAGE_KEY_PREFIX;
  }
  return `${ACTIVE_PROFILE_STORAGE_KEY_PREFIX}:${databaseName}`;
}

export function getStoredActiveProfileId(databaseName?: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(getActiveProfileStorageKey(databaseName));
  } catch {
    return null;
  }
}

export function setStoredActiveProfileId(profileId: string, databaseName?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(getActiveProfileStorageKey(databaseName), profileId);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function buildDefaultProfileForCartridge(
  cartridge: KnowledgeGraph,
  index: number,
  nowIso: string,
): ProfileMetadata {
  const isYouth =
    cartridge.defaultAudienceLevel === 'child_elementary' ||
    cartridge.defaultAudienceLevel === 'youth_middle_high';

  const profileId = isYouth ? `profile_kids_${index}` : `profile_adult_${index}`;
  const name = isYouth ? 'Kids' : index === 0 ? 'Adult Technical' : `Learner ${index + 1}`;

  return ProfileMetadataSchema.parse({
    profileId,
    name,
    audienceLevel: cartridge.defaultAudienceLevel,
    socraticStrict: true,
    activeGraphId: cartridge.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

function cloneGraph(graph: KnowledgeGraph): KnowledgeGraph {
  return GraphSchema.parse(structuredClone(graph));
}

async function seedProfilesIfEmpty(
  store: AtlasPersistenceStore,
  starterCartridges: readonly KnowledgeGraph[],
  options?: { defaultCartridgeId?: string },
): Promise<{
  profiles: ProfileMetadata[];
  activeProfile: ProfileMetadata;
  graphs: KnowledgeGraph[];
}> {
  if (starterCartridges.length === 0) {
    throw new Error('At least one starter cartridge is required to initialize Epistemic Atlas.');
  }

  let profiles = await store.listProfiles();

  if (profiles.length === 0) {
    const nowIso = new Date().toISOString();
    const created: ProfileMetadata[] = [];

    for (let i = 0; i < starterCartridges.length; i += 1) {
      const cartridge = starterCartridges[i]!;
      const profile = buildDefaultProfileForCartridge(cartridge, i, nowIso);
      await store.saveProfile(profile);
      await store.saveGraphForProfile(profile.profileId, cloneGraph(cartridge));
      created.push(profile);
    }

    profiles = created;
  }

  const storedActiveId = getStoredActiveProfileId();
  const preferredCartridgeId = options?.defaultCartridgeId ?? resolveDefaultCartridgeId();
  const preferredProfile = preferredCartridgeId
    ? profiles.find((p) => p.activeGraphId === preferredCartridgeId)
    : undefined;
  const activeProfile =
    profiles.find((p) => p.profileId === storedActiveId) ?? preferredProfile ?? profiles[0]!;

  let graphs = await store.listGraphsForProfile(activeProfile.profileId);
  if (graphs.length === 0) {
    const fallbackStarter =
      starterCartridges.find((c) => c.id === activeProfile.activeGraphId) ?? starterCartridges[0]!;
    await store.saveGraphForProfile(activeProfile.profileId, cloneGraph(fallbackStarter));
    graphs = [cloneGraph(fallbackStarter)];
  }

  setStoredActiveProfileId(activeProfile.profileId);
  return { profiles, activeProfile, graphs };
}

class DexieAtlasStore implements AtlasPersistenceStore {
  readonly backend = 'indexeddb' as const;
  private readonly db: EpistemicAtlasDB;

  constructor(databaseName?: string) {
    this.db = new EpistemicAtlasDB(databaseName);
  }

  async listProfiles(): Promise<ProfileMetadata[]> {
    const rows = await this.db.profiles.toArray();
    return rows
      .map((row) => ProfileMetadataSchema.parse(row))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getProfile(profileId: string): Promise<ProfileMetadata | undefined> {
    const row = await this.db.profiles.get(profileId);
    return row ? ProfileMetadataSchema.parse(row) : undefined;
  }

  async saveProfile(profile: ProfileMetadata): Promise<ProfileMetadata> {
    const parsed = ProfileMetadataSchema.parse(profile);
    await this.db.profiles.put(parsed);
    return parsed;
  }

  async deleteProfile(profileId: string): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.profiles, this.db.graphs, this.db.sessions, this.db.primers, this.db.spaceLinks],
      async () => {
        await this.db.profiles.delete(profileId);
        await this.db.graphs.where('profileId').equals(profileId).delete();
        await this.db.sessions.where('profileId').equals(profileId).delete();
        await this.db.primers.where('profileId').equals(profileId).delete();
        await this.db.spaceLinks.where('profileId').equals(profileId).delete();
      },
    );
  }

  async listGraphsForProfile(profileId: string): Promise<KnowledgeGraph[]> {
    const rows = await this.db.graphs.where('profileId').equals(profileId).toArray();
    return rows.map((row) => GraphSchema.parse(row.graph));
  }

  async getGraphForProfile(profileId: string, graphId: string): Promise<KnowledgeGraph | undefined> {
    const row = await this.db.graphs.get([profileId, graphId]);
    return row ? GraphSchema.parse(row.graph) : undefined;
  }

  async saveGraphForProfile(profileId: string, graph: KnowledgeGraph): Promise<KnowledgeGraph> {
    const parsed = GraphSchema.parse(graph);
    await this.db.graphs.put({
      profileId,
      id: parsed.id,
      graph: parsed,
      updatedAt: new Date().toISOString(),
    });
    return parsed;
  }

  async deleteGraphForProfile(profileId: string, graphId: string): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.graphs, this.db.sessions, this.db.primers, this.db.spaceLinks],
      async () => {
        await this.db.graphs.delete([profileId, graphId]);
        await this.db.sessions.where('[profileId+graphId]').equals([profileId, graphId]).delete();
        await this.db.primers.where('[profileId+graphId]').equals([profileId, graphId]).delete();
        await this.db.spaceLinks
          .where('profileId')
          .equals(profileId)
          .filter((row) => row.sourceGraphId === graphId || row.targetGraphId === graphId)
          .delete();
      },
    );
  }

  async saveSessionRecord(record: SessionRecord): Promise<SessionRecord> {
    const parsed = SessionRecordSchema.parse(record);
    await this.db.sessions.put(parsed);
    return parsed;
  }

  async listSessionsForNode(
    profileId: string,
    graphId: string,
    targetNodeId: string,
  ): Promise<SessionRecord[]> {
    const rows = await this.db.sessions
      .where('[profileId+graphId]')
      .equals([profileId, graphId])
      .filter((row) => row.targetNodeId === targetNodeId)
      .sortBy('completedAt');
    return rows.map((row) => SessionRecordSchema.parse(row));
  }

  async listSessionsForProfile(profileId: string): Promise<SessionRecord[]> {
    const rows = await this.db.sessions.where('profileId').equals(profileId).sortBy('completedAt');
    return rows.map((row) => SessionRecordSchema.parse(row));
  }

  async getPrimerForNode(
    profileId: string,
    graphId: string,
    nodeId: string,
  ): Promise<NodePrimer | undefined> {
    const row = await this.db.primers.get([profileId, graphId, nodeId]);
    if (!row) return undefined;
    const parsed = NodePrimerSchema.safeParse(row.primer);
    return parsed.success ? parsed.data : undefined;
  }

  async listPrimersForProfile(
    profileId: string,
  ): Promise<Array<{ graphId: string; primer: NodePrimer }>> {
    const rows = await this.db.primers.where('profileId').equals(profileId).toArray();
    const valid: Array<{ graphId: string; primer: NodePrimer }> = [];
    for (const row of rows) {
      const parsed = NodePrimerSchema.safeParse(row.primer);
      if (parsed.success) {
        valid.push({ graphId: row.graphId, primer: parsed.data });
      }
    }
    return valid;
  }

  async savePrimerForNode(
    profileId: string,
    graphId: string,
    primer: NodePrimer,
  ): Promise<NodePrimer> {
    const parsed = NodePrimerSchema.parse(primer);
    await this.db.primers.put({
      profileId,
      graphId,
      nodeId: parsed.nodeId,
      primer: parsed,
      updatedAt: new Date().toISOString(),
    });
    return parsed;
  }

  async deletePrimerForNode(profileId: string, graphId: string, nodeId: string): Promise<void> {
    await this.db.primers.delete([profileId, graphId, nodeId]);
  }

  async listSpaceLinksForProfile(profileId: string): Promise<SpaceLink[]> {
    const rows = await this.db.spaceLinks.where('profileId').equals(profileId).sortBy('createdAt');
    return rows.map((row) => SpaceLinkSchema.parse(row));
  }

  async saveSpaceLink(link: SpaceLink): Promise<SpaceLink> {
    const parsed = SpaceLinkSchema.parse(link);
    await this.db.spaceLinks.put(parsed);
    return parsed;
  }

  async deleteSpaceLink(linkId: string): Promise<void> {
    await this.db.spaceLinks.delete(linkId);
  }

  async deleteNodeArtifacts(profileId: string, graphId: string, nodeId: string): Promise<void> {
    await this.db.transaction('rw', [this.db.sessions, this.db.primers], async () => {
      await this.db.primers.delete([profileId, graphId, nodeId]);
      await this.db.sessions
        .where('[profileId+graphId]')
        .equals([profileId, graphId])
        .filter((row) => row.targetNodeId === nodeId)
        .delete();
    });
  }

  async deleteGraphArtifacts(profileId: string, graphId: string): Promise<void> {
    await this.db.transaction('rw', [this.db.sessions, this.db.primers], async () => {
      await this.db.sessions.where('[profileId+graphId]').equals([profileId, graphId]).delete();
      await this.db.primers.where('[profileId+graphId]').equals([profileId, graphId]).delete();
    });
  }

  ensureSeededProfiles(
    starterCartridges: readonly KnowledgeGraph[],
    options?: { defaultCartridgeId?: string },
  ) {
    return seedProfilesIfEmpty(this, starterCartridges, options);
  }

  async clearAll(): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.profiles, this.db.graphs, this.db.sessions, this.db.primers, this.db.spaceLinks],
      async () => {
        await this.db.profiles.clear();
        await this.db.graphs.clear();
        await this.db.sessions.clear();
        await this.db.primers.clear();
        await this.db.spaceLinks.clear();
      },
    );
  }
}

class MemoryAtlasStore implements AtlasPersistenceStore {
  readonly backend = 'memory' as const;
  private readonly profiles = new Map<string, ProfileMetadata>();
  private readonly graphs = new Map<string, StoredGraphRecord>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly primers = new Map<string, StoredPrimerRecord>();
  private readonly spaceLinks = new Map<string, SpaceLink>();

  private graphKey(profileId: string, graphId: string): string {
    return `${profileId}::${graphId}`;
  }

  private primerKey(profileId: string, graphId: string, nodeId: string): string {
    return `${profileId}::${graphId}::${nodeId}`;
  }

  async listProfiles(): Promise<ProfileMetadata[]> {
    return Array.from(this.profiles.values())
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((profile) => ProfileMetadataSchema.parse(structuredClone(profile)));
  }

  async getProfile(profileId: string): Promise<ProfileMetadata | undefined> {
    const found = this.profiles.get(profileId);
    return found ? ProfileMetadataSchema.parse(structuredClone(found)) : undefined;
  }

  async saveProfile(profile: ProfileMetadata): Promise<ProfileMetadata> {
    const parsed = ProfileMetadataSchema.parse(structuredClone(profile));
    this.profiles.set(parsed.profileId, parsed);
    return parsed;
  }

  async deleteProfile(profileId: string): Promise<void> {
    this.profiles.delete(profileId);
    for (const [key, record] of this.graphs.entries()) {
      if (record.profileId === profileId) {
        this.graphs.delete(key);
      }
    }
    for (const [id, session] of this.sessions.entries()) {
      if (session.profileId === profileId) {
        this.sessions.delete(id);
      }
    }
    for (const [key, record] of this.primers.entries()) {
      if (record.profileId === profileId) {
        this.primers.delete(key);
      }
    }
    for (const [id, link] of this.spaceLinks.entries()) {
      if (link.profileId === profileId) {
        this.spaceLinks.delete(id);
      }
    }
  }

  async listGraphsForProfile(profileId: string): Promise<KnowledgeGraph[]> {
    const results: KnowledgeGraph[] = [];
    for (const record of this.graphs.values()) {
      if (record.profileId === profileId) {
        results.push(cloneGraph(record.graph));
      }
    }
    return results;
  }

  async getGraphForProfile(profileId: string, graphId: string): Promise<KnowledgeGraph | undefined> {
    const found = this.graphs.get(this.graphKey(profileId, graphId));
    return found ? cloneGraph(found.graph) : undefined;
  }

  async saveGraphForProfile(profileId: string, graph: KnowledgeGraph): Promise<KnowledgeGraph> {
    const parsed = cloneGraph(graph);
    this.graphs.set(this.graphKey(profileId, parsed.id), {
      profileId,
      id: parsed.id,
      graph: parsed,
      updatedAt: new Date().toISOString(),
    });
    return parsed;
  }

  async deleteGraphForProfile(profileId: string, graphId: string): Promise<void> {
    this.graphs.delete(this.graphKey(profileId, graphId));
    await this.deleteGraphArtifacts(profileId, graphId);
    for (const [id, link] of this.spaceLinks.entries()) {
      if (
        link.profileId === profileId &&
        (link.sourceGraphId === graphId || link.targetGraphId === graphId)
      ) {
        this.spaceLinks.delete(id);
      }
    }
  }

  async saveSessionRecord(record: SessionRecord): Promise<SessionRecord> {
    const parsed = SessionRecordSchema.parse(structuredClone(record));
    this.sessions.set(parsed.id, parsed);
    return parsed;
  }

  async listSessionsForNode(
    profileId: string,
    graphId: string,
    targetNodeId: string,
  ): Promise<SessionRecord[]> {
    return Array.from(this.sessions.values())
      .filter(
        (s) => s.profileId === profileId && s.graphId === graphId && s.targetNodeId === targetNodeId,
      )
      .sort((a, b) => a.completedAt.localeCompare(b.completedAt))
      .map((s) => SessionRecordSchema.parse(structuredClone(s)));
  }

  async listSessionsForProfile(profileId: string): Promise<SessionRecord[]> {
    return Array.from(this.sessions.values())
      .filter((s) => s.profileId === profileId)
      .sort((a, b) => a.completedAt.localeCompare(b.completedAt))
      .map((s) => SessionRecordSchema.parse(structuredClone(s)));
  }

  async getPrimerForNode(
    profileId: string,
    graphId: string,
    nodeId: string,
  ): Promise<NodePrimer | undefined> {
    const found = this.primers.get(this.primerKey(profileId, graphId, nodeId));
    return found ? NodePrimerSchema.parse(structuredClone(found.primer)) : undefined;
  }

  async listPrimersForProfile(
    profileId: string,
  ): Promise<Array<{ graphId: string; primer: NodePrimer }>> {
    const out: Array<{ graphId: string; primer: NodePrimer }> = [];
    for (const record of this.primers.values()) {
      if (record.profileId === profileId) {
        out.push({
          graphId: record.graphId,
          primer: NodePrimerSchema.parse(structuredClone(record.primer)),
        });
      }
    }
    return out;
  }

  async savePrimerForNode(
    profileId: string,
    graphId: string,
    primer: NodePrimer,
  ): Promise<NodePrimer> {
    const parsed = NodePrimerSchema.parse(structuredClone(primer));
    this.primers.set(this.primerKey(profileId, graphId, parsed.nodeId), {
      profileId,
      graphId,
      nodeId: parsed.nodeId,
      primer: parsed,
      updatedAt: new Date().toISOString(),
    });
    return parsed;
  }

  async deletePrimerForNode(profileId: string, graphId: string, nodeId: string): Promise<void> {
    this.primers.delete(this.primerKey(profileId, graphId, nodeId));
  }

  async listSpaceLinksForProfile(profileId: string): Promise<SpaceLink[]> {
    return Array.from(this.spaceLinks.values())
      .filter((link) => link.profileId === profileId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((link) => SpaceLinkSchema.parse(structuredClone(link)));
  }

  async saveSpaceLink(link: SpaceLink): Promise<SpaceLink> {
    const parsed = SpaceLinkSchema.parse(structuredClone(link));
    this.spaceLinks.set(parsed.id, parsed);
    return parsed;
  }

  async deleteSpaceLink(linkId: string): Promise<void> {
    this.spaceLinks.delete(linkId);
  }

  async deleteNodeArtifacts(profileId: string, graphId: string, nodeId: string): Promise<void> {
    this.primers.delete(this.primerKey(profileId, graphId, nodeId));
    for (const [id, session] of this.sessions.entries()) {
      if (
        session.profileId === profileId &&
        session.graphId === graphId &&
        session.targetNodeId === nodeId
      ) {
        this.sessions.delete(id);
      }
    }
  }

  async deleteGraphArtifacts(profileId: string, graphId: string): Promise<void> {
    for (const [id, session] of this.sessions.entries()) {
      if (session.profileId === profileId && session.graphId === graphId) {
        this.sessions.delete(id);
      }
    }
    for (const [key, record] of this.primers.entries()) {
      if (record.profileId === profileId && record.graphId === graphId) {
        this.primers.delete(key);
      }
    }
  }

  ensureSeededProfiles(
    starterCartridges: readonly KnowledgeGraph[],
    options?: { defaultCartridgeId?: string },
  ) {
    return seedProfilesIfEmpty(this, starterCartridges, options);
  }

  async clearAll(): Promise<void> {
    this.profiles.clear();
    this.graphs.clear();
    this.sessions.clear();
    this.primers.clear();
    this.spaceLinks.clear();
  }
}

export function isIndexedDBAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

export function createAtlasStore(options?: {
  databaseName?: string;
  forceMemory?: boolean;
}): AtlasPersistenceStore {
  if (options?.forceMemory || !isIndexedDBAvailable()) {
    return new MemoryAtlasStore();
  }
  return new DexieAtlasStore(options?.databaseName);
}

let defaultStore: AtlasPersistenceStore | null = null;

export function getDefaultAtlasStore(): AtlasPersistenceStore {
  if (!defaultStore) {
    defaultStore = createAtlasStore();
  }
  return defaultStore;
}
